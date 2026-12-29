import { groupRow } from "./support/gateway-harness";
import assert from "node:assert/strict";
import { test } from "bun:test";
import { joinPath, jsonFormBody, prepareBody } from "@/lib/gateway/dispatch/upstream";
import { openRouterFormBody } from "@/lib/gateway/upstreams/openrouter-media";
import type { JsonMap } from "@/types/gateway";
import type { ResolvedDeployment } from "@/types/routing";

const BASE = "https://openrouter.ai/api/v1";

function deployment(kind: string, model = "bytedance-seed/seedream-4.5"): ResolvedDeployment {
  const row = (groupRow("media") as unknown as { deployments: JsonMap[] }).deployments[0];
  return { ...row, kind, model, base_url: BASE } as unknown as ResolvedDeployment;
}

test("OpenRouter image requests go to its own images endpoint", () => {
  for (const kind of ["openrouter", "openrouter_eu"]) {
    assert.equal(joinPath(deployment(kind), "/images/generations"), `${BASE}/images`);
    assert.equal(joinPath(deployment(kind), "/v1/images/edits"), `${BASE}/images`);
    assert.equal(joinPath(deployment(kind), "/audio/speech"), `${BASE}/audio/speech`);
    assert.equal(joinPath(deployment(kind), "/videos/job-1/content"), `${BASE}/videos/job-1/content`);
    assert.equal(joinPath(deployment(kind), "/chat/completions"), `${BASE}/chat/completions`);
  }
  assert.throws(() => joinPath(deployment("openrouter"), "/images/variations"), { code: "unsupported_endpoint" });
  assert.equal(joinPath(deployment("openai_compat"), "/images/generations"), `${BASE}/images/generations`);
});

test("OpenRouter image bodies carry a shape every model understands", () => {
  const body = { model: "painter", prompt: "a fox", n: 1, size: "1024x1536", quality: "hd", style: "vivid" };
  const sent = (change: JsonMap = {}, model?: string) =>
    prepareBody(deployment("openrouter", model), "/images/generations", { ...body, ...change });
  assert.deepEqual(sent(), { model: "bytedance-seed/seedream-4.5", prompt: "a fox", aspect_ratio: "2:3", quality: "high" });
  assert.equal(sent({ size: "1792x1024" }).aspect_ratio, "16:9");
  assert.equal(sent({ size: "1024x1024" }).aspect_ratio, "1:1");
  assert.equal(sent({ size: "2K" }).size, "2K");
  assert.equal("size" in sent({ size: "auto" }), false);
  assert.deepEqual([sent({ resolution: "1K" }).size, sent({ resolution: "1K" }).aspect_ratio], ["1024x1536", undefined]);
  assert.equal(sent({}, "openai/gpt-image-2").size, "1024x1536");
  assert.deepEqual([sent({ n: 3 }).n, sent({ n: "3" }).n, sent({ n: null }).n], [3, 3, undefined]);
  for (const n of [0, 11, 1.5, "many"]) assert.throws(() => sent({ n }), { code: "invalid_request" });
  assert.deepEqual(prepareBody(deployment("openai_compat"), "/images/generations", body), { ...body, model: "bytedance-seed/seedream-4.5" });
});

test("OpenRouter image edits send their sources as references", async () => {
  const url = "data:image/png;base64,AAAA";
  const json = prepareBody(deployment("openrouter"), "/images/edits", { prompt: "blue", images: [{ image_url: url }] });
  assert.deepEqual(json.input_references, [{ type: "image_url", image_url: { url } }]);
  assert.equal("images" in json, false);
  assert.throws(() => prepareBody(deployment("openrouter"), "/images/edits", { prompt: "x", mask: { image_url: url } }), {
    code: "unsupported_parameter",
  });

  const form = new FormData();
  form.set("prompt", "blue");
  form.set("n", "1");
  form.append("image[]", new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" }));
  form.append("image[]", new File([new Uint8Array([4])], "b.webp", { type: "image/webp" }));
  const fields = await jsonFormBody(deployment("openrouter"), "/images/edits", form);
  const sent = prepareBody(deployment("openrouter"), "/images/edits", fields!);
  assert.deepEqual(sent.input_references, [
    { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
    { type: "image_url", image_url: { url: "data:image/webp;base64,BA==" } },
  ]);
  assert.deepEqual([sent.prompt, "n" in sent, "image[]" in sent], ["blue", false, false]);
  assert.equal(await jsonFormBody(deployment("openai"), "/images/edits", form), null);
  assert.equal(await jsonFormBody(deployment("openrouter"), "/audio/transcriptions", form), null);
});

test("OpenRouter speech defaults to mp3 like OpenAI", () => {
  const body = { input: "Hallo", voice: "Lena" };
  assert.equal(prepareBody(deployment("openrouter"), "/audio/speech", body).response_format, "mp3");
  assert.equal(prepareBody(deployment("openrouter"), "/audio/speech", { ...body, response_format: "wav" }).response_format, "wav");
  assert.equal("response_format" in prepareBody(deployment("openai"), "/audio/speech", body), false);
});

test("OpenRouter speech picks a format the model is known to support", () => {
  const body = { input: "Hallo", voice: "Kore" };
  const format = (formats: string[], change: JsonMap = {}) => {
    const dep = { ...deployment("openrouter", "google/gemini-2.5-flash-tts"), facts: { media: { formats } } };
    return prepareBody(dep, "/audio/speech", { ...body, ...change }).response_format;
  };
  assert.equal(format(["pcm", "wav"]), "wav");
  assert.equal(format(["pcm", "mp3"]), "mp3");
  assert.equal(format(["pcm"]), "pcm");
  assert.equal(format(["ulaw"]), "ulaw");
  assert.equal(format([]), "mp3");
  assert.equal(format(["pcm", "wav"], { response_format: "mp3" }), "mp3");
});

test("OpenRouter videos start from the given image", async () => {
  const url = "data:image/png;base64,AAAA";
  const sent = prepareBody(deployment("openrouter", "google/veo-3.1"), "/videos", {
    prompt: "a fox",
    seconds: "8",
    size: "720x1280",
    input_reference: { image_url: url },
  });
  assert.deepEqual(sent, {
    model: "google/veo-3.1",
    prompt: "a fox",
    size: "720x1280",
    duration: 8,
    frame_images: [{ type: "image_url", image_url: { url }, frame_type: "first_frame" }],
  });
  const form = new FormData();
  form.set("seconds", "4");
  form.set("input_reference", new File([new Uint8Array([1])], "a.png", { type: "image/png" }));
  assert.deepEqual(await openRouterFormBody(form), { seconds: "4", input_reference: "data:image/png;base64,AQ==" });
});
