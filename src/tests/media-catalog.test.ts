import { gateway, groupRow, MODEL, resetGateway, virtualKeyRow } from "./support/gateway-harness";
import { recordedDb } from "./support/recorded-db";
import assert from "node:assert/strict";
import { test, afterEach, beforeEach } from "bun:test";
import { runAsPrincipal } from "@/lib/auth/delegation";
import { forgetMediaCatalog, loadMediaCatalog, mediaModelFor, mediaOnlyAliases } from "@/lib/gateway/media/media-catalog";
import { forgetMediaPrices } from "@/lib/gateway/media/media-price-cache";
import { clearMediaPrice, setMediaPrice } from "@/lib/gateway/media/media-prices";
import { mediaModalityFilter } from "@/lib/gateway/endpoints/models-route";
import { forgetModelNames } from "@/lib/gateway/routing/name-route";
import { diffDiscovered } from "@/lib/gateway/upstreams/discovery";
import { discoveredOf, reportedModalities, reportedVoices } from "@/lib/gateway/upstreams/provider-prices";
import { catalogOwnedGroups } from "@/lib/providers/provider-removal";
import type { AuthenticatedSession } from "@/types/auth";
import type { JsonMap } from "@/types/gateway";
import type { MediaCatalogModel } from "@/types/media";

const HEADERS = { authorization: "Bearer sk-hub-test" };
const PROVIDER_ID = "prov-router";
const PROVIDER_NAME = "Router Account";

type PriceRow = { alias: string; rates: unknown };

const state = { prices: [] as PriceRow[] };

function route(alias: string, model: string, change: Record<string, unknown> = {}, providerId: string | null = null) {
  const row = groupRow(alias, change);
  row.deployments[0]!.model = model;
  row.deployments[0]!.providerId = providerId as never;
  return row;
}

function seed(): void {
  resetGateway();
  forgetModelNames();
  gateway.groups.clear();
  gateway.groups.set(MODEL, groupRow(MODEL));
  gateway.groups.set("imagen", route("imagen", "imagen-4.0-generate-001", { displayName: "Imagen 4", vendor: "" }));
  gateway.groups.set("imagen-old", route("imagen-old", "imagen-3.0-generate-002", { enabled: false }));
  gateway.groups.set("painter", route("painter", "acme/painter-v2", {}, PROVIDER_ID));
  gateway.groups.set("stable-diffusion-3", route("stable-diffusion-3", "sd3-local"));
  state.prices = [];
  recordedDb.reset({
    MediaPrice: {
      all: () => state.prices,
      first: (call) => state.prices.find((row) => JSON.stringify(call.where).includes(`"${row.alias}"`)) ?? null,
    },
    ProviderConnection: {
      all: () => [
        {
          id: PROVIDER_ID,
          name: PROVIDER_NAME,
          kind: "openrouter",
          discovered: [
            {
              id: "acme/painter-v2",
              name: "Painter",
              inputModalities: ["text", "image"],
              outputModalities: ["image"],
            },
          ],
        },
      ],
    },
  });
  forgetMediaPrices();
  forgetMediaCatalog();
}

function operator(permissions = ["models:manage"]): AuthenticatedSession {
  return {
    error: false,
    sessionId: "",
    user: { id: "u1", username: "ops", orgId: null } as AuthenticatedSession["user"],
    isOwner: false,
    role: null,
    permissions,
    secondFactor: "TOTP",
    ipAddress: null,
    userAgent: null,
  } as AuthenticatedSession;
}

function byAlias(models: MediaCatalogModel[]): Map<string, MediaCatalogModel> {
  return new Map(models.map((model) => [model.alias, model]));
}

beforeEach(seed);

afterEach(() => {
  gateway.groups.clear();
  gateway.groups.set(MODEL, groupRow(MODEL));
  forgetMediaCatalog();
});

test("the catalog indexes groups by registry, provider modalities, and name, and skips chat models", async () => {
  const catalog = await loadMediaCatalog();
  const models = byAlias(catalog.models);
  assert.deepEqual([...models.keys()], ["imagen", "imagen-old", "painter", "stable-diffusion-3"]);
  const imagen = models.get("imagen")!;
  assert.equal(imagen.indexedBy, "registry");
  assert.equal(imagen.displayName, "Imagen 4");
  assert.equal(imagen.vendor, "google");
  assert.deepEqual(imagen.operations, ["image.generation"]);
  assert.deepEqual(imagen.pricing, {
    source: "reference",
    asOf: "2026-12",
    estimated: false,
    rates: [{ unit: "image", price: 0.04 }],
    referenceRates: [{ unit: "image", price: 0.04 }],
  });
  assert.deepEqual(imagen.providers, [{ providerId: "", name: "OpenAI-compatible", kind: "openai_compat", model: "imagen-4.0-generate-001" }]);
  const painter = models.get("painter")!;
  assert.equal(painter.indexedBy, "provider");
  assert.deepEqual(painter.operations, ["image.generation", "image.edit"]);
  assert.deepEqual(painter.capabilities.inputs, ["text", "image"]);
  assert.deepEqual(painter.pricing, { source: "none", asOf: "", estimated: false, rates: [], referenceRates: [] });
  assert.deepEqual(painter.providers, [{ providerId: PROVIDER_ID, name: PROVIDER_NAME, kind: "openrouter", model: "acme/painter-v2" }]);
  assert.equal(models.get("stable-diffusion-3")?.indexedBy, "name");
  assert.equal(models.get("stable-diffusion-3")?.modality, "image");
  assert.equal(models.get("imagen-old")?.enabled, false);
  const generation = catalog.routes.find((route) => route.operation === "image.generation");
  assert.equal(generation?.path, "/api/v1/images/generations");
  assert.deepEqual(generation?.models, ["imagen", "painter", "stable-diffusion-3"]);
  assert.deepEqual(catalog.routes.find((route) => route.operation === "image.edit")?.models, ["painter"]);
  assert.equal(catalog.currency, "USD");
  assert.match(catalog.revision, /^[0-9a-f]{12}$/);
});

test("OpenRouter speech, transcription, and image editing models get their own operations and voices", async () => {
  const discovered = [
    { id: "acme/speaker", name: "Speaker", inputModalities: ["text"], outputModalities: ["speech"], voices: ["Lena", "Tom"] },
    { id: "acme/listener", name: "Listener", inputModalities: ["audio"], outputModalities: ["transcription"] },
    { id: "acme/cutout", name: "Cutout", inputModalities: ["image"], outputModalities: ["image"] },
    { id: "acme/talker", name: "Talker", inputModalities: ["text"], outputModalities: ["text", "audio"] },
    { id: "acme/motion", name: "Motion", inputModalities: ["text", "image"], outputModalities: ["video"] },
  ];
  for (const { id } of discovered) gateway.groups.set(id.slice(5), route(id.slice(5), id, {}, PROVIDER_ID));
  recordedDb.handlers.ProviderConnection!.all = () => [{ id: PROVIDER_ID, name: PROVIDER_NAME, kind: "openrouter", discovered }];
  forgetMediaCatalog();
  const models = byAlias((await loadMediaCatalog()).models);
  const speaker = models.get("speaker")!;
  assert.deepEqual([speaker.modality, speaker.operations], ["audio", ["audio.speech"]]);
  assert.deepEqual([speaker.capabilities.outputs, speaker.capabilities.voices], [["audio"], ["Lena", "Tom"]]);
  const listener = models.get("listener")!;
  assert.deepEqual([listener.modality, listener.operations, listener.capabilities.outputs], ["audio", ["audio.transcription"], ["text"]]);
  assert.deepEqual(models.get("cutout")?.operations, ["image.edit"]);
  assert.deepEqual(models.get("motion")?.operations, ["video.generation"]);
  assert.equal(models.has("talker"), false);
  assert.deepEqual([...mediaOnlyAliases([...models.values()])].filter((alias) => alias !== "painter").sort(), [
    "cutout",
    "imagen",
    "imagen-old",
    "listener",
    "motion",
    "speaker",
    "stable-diffusion-3",
  ]);
});

test("the revision follows content, not the generation time", async () => {
  const first = await loadMediaCatalog();
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await loadMediaCatalog();
  assert.notEqual(first.generatedAt, second.generatedAt);
  assert.equal(first.revision, second.revision);
  state.prices = [{ alias: "imagen", rates: [{ unit: "image", price: 0.05 }] }];
  forgetMediaPrices();
  const priced = await loadMediaCatalog();
  assert.notEqual(priced.revision, first.revision);
  const imagen = byAlias(priced.models).get("imagen")!;
  assert.equal(imagen.pricing.source, "operator");
  assert.deepEqual(imagen.pricing.rates, [{ unit: "image", price: 0.05 }]);
  assert.deepEqual(imagen.pricing.referenceRates, [{ unit: "image", price: 0.04 }]);
});

test("setting and clearing an operator price validates, audits, and answers the updated model", async () => {
  await runAsPrincipal(operator(), async () => {
    await assert.rejects(setMediaPrice("imagen", [{ unit: "image", price: -1 }]), /INVALID_RATES/);
    await assert.rejects(setMediaPrice(MODEL, [{ unit: "image", price: 1 }]), /NOT_FOUND/);
    await assert.rejects(setMediaPrice("missing", [{ unit: "image", price: 1 }]), /NOT_FOUND/);
    recordedDb.handlers.MediaPrice!.upsert = (call) => {
      const data = call.data as { create: PriceRow };
      state.prices = [{ alias: data.create.alias, rates: data.create.rates }];
      return data.create;
    };
    const saved = await setMediaPrice("Imagen", [{ unit: "image", price: 0.05, match: { size: "1024x1024" } }]);
    assert.equal(saved.alias, "imagen");
    assert.equal(saved.pricing.source, "operator");
    assert.deepEqual(saved.pricing.rates, [{ unit: "image", price: 0.05, match: { size: "1024x1024" } }]);
    const [upsert] = recordedDb.called("MediaPrice", "upsert");
    assert.deepEqual((upsert!.data as { create: JsonMap }).create.updatedBy, "u1");
    const audits = recordedDb.called("GatewayAuditLog", "create").map((call) => call.data as JsonMap);
    assert.equal(audits.at(-1)?.action, "media_price.create");
    assert.equal(audits.at(-1)?.objectId, "imagen");

    recordedDb.handlers.MediaPrice!.deleteAndCount = () => {
      state.prices = [];
      return 1;
    };
    const cleared = await clearMediaPrice("imagen");
    assert.equal(cleared.pricing.source, "reference");
    const last = recordedDb.called("GatewayAuditLog", "create").at(-1)?.data as JsonMap;
    assert.equal(last.action, "media_price.delete");
  });
  await runAsPrincipal(operator([]), async () => {
    await assert.rejects(setMediaPrice("imagen", [{ unit: "image", price: 1 }]));
  });
  assert.equal(recordedDb.called("MediaPrice", "upsert").length, 1);
});

test("mediaModelFor finds one model by alias and answers null for chat models", async () => {
  assert.equal((await mediaModelFor("painter"))?.indexedBy, "provider");
  assert.equal(await mediaModelFor(MODEL), null);
});

test("the output modality filter accepts only media modality lists", () => {
  assert.deepEqual([...(mediaModalityFilter("image, Audio") ?? [])], ["image", "audio"]);
  assert.deepEqual([...(mediaModalityFilter("speech,transcription") ?? [])], ["speech", "transcription"]);
  assert.equal(mediaModalityFilter("decisions"), null);
  assert.equal(mediaModalityFilter("text,image"), null);
  assert.equal(mediaModalityFilter(""), null);
});

async function listModels(query = ""): Promise<JsonMap[]> {
  const { GET } = await import("@/app/api/v1/models/route");
  const res = await GET(new Request(`http://hub.local/api/v1/models${query}`, { headers: HEADERS }));
  assert.equal(res.status, 200);
  return ((await res.json()) as { data: JsonMap[] }).data;
}

test("the models list adds media fields to media models only and never shows providers", async () => {
  const listed = await listModels();
  const ids = listed.map((entry) => String(entry.id));
  assert.ok(ids.includes(MODEL));
  const chat = listed.find((entry) => entry.id === MODEL)!;
  assert.equal("media" in chat, false);
  assert.equal("architecture" in chat, false);
  const imagen = listed.find((entry) => entry.id === "imagen")!;
  assert.deepEqual(imagen.architecture, { modality: "image", input_modalities: ["text"], output_modalities: ["image"] });
  assert.deepEqual(imagen.media, {
    operations: ["image.generation"],
    endpoints: [{ operation: "image.generation", method: "POST", path: "/v1/images/generations" }],
    capabilities: {
      sizes: ["1024x1024", "1408x768", "768x1408", "1280x896", "896x1280"],
      qualities: [],
      formats: ["png", "jpeg"],
      voices: [],
      durations: [],
      resolutions: [],
      max_images: 4,
      max_input_characters: null,
      streaming: false,
    },
    pricing: { currency: "USD", source: "reference", as_of: "2026-12", estimated: false, rates: [{ unit: "image", price: 0.04 }] },
  });
  const text = JSON.stringify(listed);
  assert.equal(text.includes(PROVIDER_ID), false);
  assert.equal(text.includes(PROVIDER_NAME), false);
  assert.equal(text.includes("upstream.test"), false);
  assert.equal(text.includes("acme/painter-v2"), false);
});

test("output_modalities lists only permitted media models of the asked modalities", async () => {
  const images = (await listModels("?output_modalities=image")).map((entry) => entry.id);
  assert.deepEqual(images, ["imagen", "painter", "stable-diffusion-3"]);
  assert.deepEqual(await listModels("?output_modalities=video,audio"), []);
  const unfiltered = await listModels("?output_modalities=text,image");
  assert.ok(unfiltered.some((entry) => entry.id === MODEL));
  gateway.key = virtualKeyRow({ models: ["painter"] });
  assert.deepEqual(
    (await listModels("?output_modalities=image")).map((entry) => entry.id),
    ["painter"],
  );
});

const CAPABLE = [
  {
    id: "acme/speaker",
    inputModalities: ["text"],
    outputModalities: ["speech"],
    voices: ["Lena", "Tom"],
    parameters: [],
    media: { formats: ["pcm", "wav"] },
  },
  { id: "acme/listener", inputModalities: ["audio"], outputModalities: ["transcription"], parameters: [] },
  {
    id: "acme/motion",
    inputModalities: ["text", "image"],
    outputModalities: ["video"],
    media: { durations: [4, 5], resolutions: ["720p"], aspectRatios: ["16:9"], frames: ["first_frame"], sound: true },
  },
  { id: "acme/thinker", inputModalities: ["text", "image"], outputModalities: ["text"], parameters: ["tools", "reasoning"] },
];

function seedCapable(providerId: string): void {
  for (const { id } of CAPABLE) gateway.groups.set(id.slice(5), route(id.slice(5), id, {}, providerId));
  recordedDb.handlers.ProviderConnection!.all = () => [{ id: providerId, name: PROVIDER_NAME, kind: "openrouter", discovered: CAPABLE }];
  forgetMediaCatalog();
}

test("output_modalities tells speech and transcription apart and never falls back to every model", async () => {
  seedCapable("prov-filter");
  const ids = async (query: string) => (await listModels(`?output_modalities=${query}`)).map((entry) => String(entry.id)).sort();
  assert.deepEqual(await ids("speech"), ["speaker"]);
  assert.deepEqual(await ids("transcription"), ["listener"]);
  assert.deepEqual(await ids("audio"), ["listener", "speaker"]);
  assert.deepEqual(await ids("speech,video"), ["motion", "speaker"]);
  gateway.groups.delete("speaker");
  forgetMediaCatalog();
  assert.deepEqual(await ids("speech"), []);
});

test("both model lists carry the reported architecture, parameters, and voices", async () => {
  seedCapable("prov-fields");
  const byId = (entries: JsonMap[]) => new Map(entries.map((entry) => [entry.id, entry]));
  const api = byId(await listModels());
  assert.deepEqual(api.get("thinker")!.architecture, {
    modality: "text+image->text",
    input_modalities: ["text", "image"],
    output_modalities: ["text"],
  });
  assert.deepEqual(api.get("thinker")!.supported_parameters, ["tools", "reasoning"]);
  assert.equal("supported_voices" in api.get("thinker")!, false);
  assert.deepEqual(api.get("speaker")!.supported_voices, ["Lena", "Tom"]);
  assert.equal("supported_parameters" in api.get(MODEL)!, false);
  const speaker = (api.get("speaker")!.media as JsonMap).capabilities as JsonMap;
  assert.deepEqual(
    [speaker.formats, speaker.voices],
    [
      ["pcm", "wav"],
      ["Lena", "Tom"],
    ],
  );
  const motion = (api.get("motion")!.media as JsonMap).capabilities as JsonMap;
  assert.deepEqual(
    [motion.durations, motion.resolutions, motion.aspect_ratios, motion.frame_images, motion.generate_audio],
    [[4, 5], ["720p"], ["16:9"], ["first_frame"], true],
  );

  const { GET } = await import("@/app/api/subscription/v1/models/route");
  const res = await GET(new Request("http://hub.local/api/subscription/v1/models", { headers: HEADERS }));
  assert.equal(res.status, 200);
  const subscription = byId(((await res.json()) as { data: JsonMap[] }).data);
  for (const name of ["thinker", "speaker", "listener", "motion"]) {
    const entry = subscription.get(`api/${name}`)!;
    for (const field of ["architecture", "supported_parameters", "supported_voices"]) {
      assert.deepEqual(entry[field], api.get(name)![field], `${name} ${field}`);
    }
  }
});

test("retrieving a media model adds its media fields", async () => {
  const { GET } = await import("@/app/api/v1/models/[id]/route");
  const media = await GET(new Request("http://hub.local/api/v1/models/imagen", { headers: HEADERS }), {
    params: Promise.resolve({ id: "imagen" }),
  });
  const entry = (await media.json()) as JsonMap;
  assert.equal(entry.id, "imagen");
  assert.equal((entry.media as JsonMap).operations instanceof Array, true);
  const chat = await GET(new Request(`http://hub.local/api/v1/models/${MODEL}`, { headers: HEADERS }), {
    params: Promise.resolve({ id: MODEL }),
  });
  assert.equal("media" in ((await chat.json()) as JsonMap), false);
});

test("discovery keeps reported modalities and leaves models without them unchanged", () => {
  assert.deepEqual(reportedModalities({ architecture: { input_modalities: ["text", "Image"], output_modalities: ["image"] } }), {
    inputModalities: ["text", "image"],
    outputModalities: ["image"],
  });
  assert.deepEqual(reportedModalities({ output_modalities: ["audio"] }), { outputModalities: ["audio"] });
  assert.deepEqual(reportedModalities({ id: "gpt-4o" }), {});
  assert.deepEqual(reportedVoices({ supported_voices: ["Lena", " Lena ", "", 7] }), { voices: ["Lena"] });
  assert.deepEqual(reportedVoices({ supported_voices: null }), {});
  const stored = [
    { id: "a", name: "A", ownedBy: "x", contextLength: 0, costInputPer1k: 0, costOutputPer1k: 0, priceSource: "none" },
    {
      id: "b",
      name: "B",
      ownedBy: "x",
      contextLength: 0,
      costInputPer1k: 0,
      costOutputPer1k: 0,
      priceSource: "none",
      outputModalities: ["image"],
    },
  ];
  const read = discoveredOf(stored);
  assert.equal("outputModalities" in read[0]!, false);
  assert.deepEqual(read[1]?.outputModalities, ["image"]);
  assert.equal(diffDiscovered(read, discoveredOf(stored)).changed, false);
  const first = diffDiscovered(discoveredOf([stored[0]]), discoveredOf([{ ...stored[0], outputModalities: ["text"] }]));
  assert.deepEqual([first.added, first.removed, first.repriced], [[], [], []]);
});

test("removing a provider keeps an emptied group that carries an operator media price", () => {
  const plain = {
    enabled: true,
    billingMode: "routed",
    overflowGroup: "",
    fallbackGroups: [],
    autoRoutes: null,
    mergeSystemMessages: false,
    sessionAffinity: false,
    priceWindows: 0,
  };
  assert.deepEqual(
    catalogOwnedGroups(
      [
        { alias: "owned", ...plain },
        { alias: "priced", ...plain, mediaPrice: true },
      ],
      new Set(),
    ),
    ["owned"],
  );
});
