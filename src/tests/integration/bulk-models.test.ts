import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import db from "@/lib/db/prisma";
import { runAsPrincipal } from "@/lib/auth/delegation";
import { stopLocalCatalogTasks } from "@/lib/gateway/catalog/catalog-tasks";
import { deleteCatalogGroups, setCatalogGroupsActive } from "@/lib/models/bulk-catalog";
import { deleteModelGroups, loadModelReferences, setModelGroupsEnabled } from "@/lib/models/bulk-groups";
import { deleteProvider } from "@/lib/providers/connections";
import { loadProviderRemoval } from "@/lib/providers/removal-preview";
import { closeDatabase, ownerSession, uniqueName } from "./support/database";

afterAll(closeDatabase);

async function provider(name: string, extra: object = {}) {
  return db.orm.public.ProviderConnection.create({ name: uniqueName(name), kind: "openrouter", ...extra });
}

async function group(alias: string, providerIds: string[] = [], extra: object = {}) {
  await db.orm.public.ModelGroup.create({
    alias,
    ...extra,
    ...(providerIds.length
      ? {
          deployments: (relation: { create: (rows: object[]) => unknown }) =>
            relation.create(providerIds.map((providerId) => ({ kind: "openrouter", providerId, model: alias }))),
        }
      : {}),
  } as Parameters<typeof db.orm.public.ModelGroup.create>[0]);
}

async function existing(aliases: string[]) {
  const rows = await db.orm.public.ModelGroup.where((row) => row.alias.in(aliases))
    .select("alias", "enabled")
    .orderBy((row) => row.alias.asc())
    .all();
  return Object.fromEntries(rows.map((row) => [row.alias, row.enabled]));
}

async function auditsOf(actor: string, action: string) {
  const rows = await db.orm.public.GatewayAuditLog.where({ actor, action }).select("objectId", "beforeJson").all();
  return rows.sort((a, b) => a.objectId.localeCompare(b.objectId));
}

test("many models are switched and deleted at once, with routes, media prices, audits, and a report on the rest", async () => {
  const owner = await ownerSession();
  const upstream = await provider("bulk");
  const [first, second, kept, missing] = ["a", "b", "kept", "missing"].map((name) => uniqueName(`bulk-${name}`)) as [
    string,
    string,
    string,
    string,
  ];
  const templateName = uniqueName("bulk-preset");
  try {
    await group(first, [upstream.id]);
    await group(second, [], { enabled: false });
    await group(kept, [upstream.id], { fallbackGroups: [first], overflowGroup: second });
    await db.orm.public.MediaPrice.create({ alias: first, rates: [] });
    await db.orm.public.ModelTemplate.create({ name: templateName, models: [first, kept] });

    const switched = await runAsPrincipal(owner, () => setModelGroupsEnabled({ aliases: [first, second, missing], enabled: false }));
    assert.deepEqual(switched, { done: [first, second], failed: [{ alias: missing, code: "NOT_FOUND" }] });
    assert.deepEqual(await existing([first, second, kept]), { [first]: false, [second]: false, [kept]: true });
    assert.deepEqual(
      (await auditsOf(owner.user.id, "model.disable")).map((row) => row.objectId),
      [first],
    );

    const references = await runAsPrincipal(owner, () => loadModelReferences({ aliases: [first, second] }));
    assert.deepEqual(references.presets, [templateName]);
    assert.deepEqual(references.fallbacks, [kept]);

    const deleted = await runAsPrincipal(owner, () => deleteModelGroups({ aliases: [first, second, missing] }));
    assert.deepEqual(deleted, { done: [first, second], failed: [{ alias: missing, code: "NOT_FOUND" }] });
    assert.deepEqual(await existing([first, second, kept]), { [kept]: true });
    assert.equal((await db.orm.public.Deployment.where({ groupAlias: first }).all()).length, 0);
    assert.equal((await db.orm.public.MediaPrice.where({ alias: first }).all()).length, 0);
    const audits = await auditsOf(owner.user.id, "model.delete");
    assert.deepEqual(
      audits.map((row) => row.objectId),
      [first, second].sort(),
    );
    assert.equal(JSON.parse(audits.find((row) => row.objectId === first)!.beforeJson).deployments[0].providerId, upstream.id);
  } finally {
    await db.orm.public.ModelTemplate.where({ name: templateName }).deleteAndCount();
    await db.orm.public.MediaPrice.where({ alias: first }).deleteAndCount();
    await db.orm.public.ModelGroup.where((row) => row.alias.in([first, second, kept])).deleteAndCount();
    await db.orm.public.ProviderConnection.where({ id: upstream.id }).deleteAndCount();
    await db.orm.public.GatewayAuditLog.where({ actor: owner.user.id }).deleteAndCount();
    await db.orm.public.User.where({ id: owner.user.id }).deleteAndCount();
  }
});

test("disconnecting a provider deletes the confirmed models that it leaves empty and no others", async () => {
  const owner = await ownerSession();
  const gone = await provider("gone");
  const other = await provider("other");
  const names = {
    plain: uniqueName("plain"),
    priced: uniqueName("priced"),
    unconfirmed: uniqueName("unconfirmed"),
    shared: uniqueName("shared"),
  };
  try {
    await group(names.plain, [gone.id]);
    await group(names.priced, [gone.id], { billingMode: "custom" });
    await group(names.unconfirmed, [gone.id], { enabled: false });
    await group(names.shared, [gone.id, other.id], { billingMode: "custom" });

    const preview = await runAsPrincipal(owner, () => loadProviderRemoval(gone.id));
    assert.deepEqual(preview.removedGroups, [names.plain]);
    assert.deepEqual([...preview.emptyGroups].sort(), [names.priced, names.unconfirmed].sort());
    assert.equal(preview.canDeleteModels, true);

    const result = await runAsPrincipal(owner, () => deleteProvider(gone.id, { models: [names.priced, names.shared] }));
    stopLocalCatalogTasks();
    assert.deepEqual(result.removedGroups, [names.plain]);
    assert.deepEqual(result.deletedGroups, [names.priced]);
    assert.deepEqual(result.emptyGroups, [names.unconfirmed]);
    assert.deepEqual(await existing(Object.values(names)), { [names.shared]: true, [names.unconfirmed]: false });
    assert.deepEqual(
      (await auditsOf(owner.user.id, "model.delete")).map((row) => row.objectId),
      [names.priced],
    );
  } finally {
    stopLocalCatalogTasks();
    await db.orm.public.ModelGroup.where((row) => row.alias.in(Object.values(names))).deleteAndCount();
    await db.orm.public.ProviderConnection.where((row) => row.id.in([gone.id, other.id])).deleteAndCount();
    await db.orm.public.GatewayAuditLog.where({ actor: owner.user.id }).deleteAndCount();
    await db.orm.public.User.where({ id: owner.user.id }).deleteAndCount();
  }
});

test("the catalog switches existing models, creates missing ones, and names those it cannot create", async () => {
  const owner = await ownerSession();
  const [off, fresh, unknown] = ["off", "fresh", "unknown"].map((name) => uniqueName(`catalog-${name}`)) as [string, string, string];
  const upstream = await provider("catalog", {
    discovered: [{ id: fresh, name: fresh, ownedBy: "", contextLength: 0, costInputPer1k: 0, costOutputPer1k: 0, priceSource: "none" }],
  });
  try {
    await group(off, [], { enabled: false });
    await db.orm.public.CatalogEntry.create({ providerId: upstream.id, upstreamId: fresh, alias: fresh, source: "rule", confidence: 1 });

    const activated = await runAsPrincipal(owner, () => setCatalogGroupsActive({ aliases: [off, unknown, fresh], enabled: true }));
    assert.deepEqual(activated.done, [off, fresh]);
    assert.deepEqual(activated.failed, [{ alias: unknown, code: "CATALOG_NOTHING_TO_ACTIVATE" }]);
    assert.deepEqual(await existing([off, fresh, unknown]), { [fresh]: true, [off]: true });
    const states = () => activated.view.families.flatMap((family) => family.variants);
    assert.equal(states().find((view) => view.alias === off)?.routing, "none");
    assert.equal(states().find((view) => view.alias === fresh)?.routing, "usable");

    const deleted = await runAsPrincipal(owner, () => deleteCatalogGroups({ aliases: [off, fresh] }));
    assert.deepEqual(deleted.done, [off, fresh]);
    const left = deleted.view.families.flatMap((family) => family.variants);
    assert.equal(
      left.some((view) => view.alias === off),
      false,
    );
    assert.equal(left.find((view) => view.entries.some((entry) => entry.upstreamId === fresh))?.state, "missing");
  } finally {
    stopLocalCatalogTasks();
    await db.orm.public.ModelGroup.where((row) => row.alias.in([off, fresh])).deleteAndCount();
    await db.orm.public.ProviderConnection.where({ id: upstream.id }).deleteAndCount();
    await db.orm.public.GatewayAuditLog.where({ actor: owner.user.id }).deleteAndCount();
    await db.orm.public.User.where({ id: owner.user.id }).deleteAndCount();
  }
});
