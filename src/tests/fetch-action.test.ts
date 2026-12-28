import assert from "node:assert/strict";
import { afterEach, spyOn, test } from "bun:test";
import { fetchAction, settleAction } from "@/lib/http/action-result";

const answers = spyOn(globalThis, "fetch");

afterEach(() => {
  answers.mockReset();
});

function reply(response: Response) {
  answers.mockImplementation((async () => response) as unknown as typeof fetch);
}

test("a console read returns its body, or the problem code as an action failure", async () => {
  reply(Response.json({ range: 7 }));
  assert.deepEqual(await fetchAction("/internal-api/x"), { range: 7 });
  reply(Response.json({ code: "FORBIDDEN" }, { status: 403 }));
  assert.deepEqual(await fetchAction("/internal-api/x"), { ok: false, error: "FORBIDDEN", message: "FORBIDDEN" });
});

test("a sign-in page, a broken body, and a lost connection read as a failed request", async () => {
  const failed = { ok: false, error: "REQUEST_FAILED", message: "REQUEST_FAILED" };
  reply(new Response("<html></html>", { headers: { "content-type": "text/html" } }));
  assert.deepEqual(await fetchAction("/internal-api/x"), failed);
  reply(Response.json({ code: "not a code" }, { status: 502 }));
  assert.deepEqual(await fetchAction("/internal-api/x"), failed);
  answers.mockImplementation((async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch);
  assert.deepEqual(await settleAction(() => fetchAction("/internal-api/x")), failed);
});

test("access status survives a missing or malformed problem body", async () => {
  reply(new Response(null, { status: 401 }));
  assert.deepEqual(await fetchAction("/internal-api/x"), { ok: false, error: "UNAUTHORIZED", message: "UNAUTHORIZED" });
  reply(new Response("Denied", { status: 403 }));
  assert.deepEqual(await fetchAction("/internal-api/x"), { ok: false, error: "FORBIDDEN", message: "FORBIDDEN" });
  reply(Response.json({ code: "REQUEST_FAILED" }, { status: 403 }));
  assert.deepEqual(await fetchAction("/internal-api/x"), { ok: false, error: "FORBIDDEN", message: "FORBIDDEN" });
});
