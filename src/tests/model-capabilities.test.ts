import assert from "node:assert/strict";
import { ALL_ROLES, ALL_TAGS, visibleFamilies } from "@/app/(app)/models/_components/catalog-filter";
import { selectionView, targetsOf } from "@/app/(app)/models/_components/model-selection";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import CapabilityBadges from "@/app/(app)/models/_components/capability-badges";
import CapabilityDetails from "@/app/(app)/models/_components/capability-details";
import {
  ALL_CAPABILITIES,
  durationRange,
  hasCapability,
  offeredCapabilities,
  roleNeedsChip,
  routedCapabilities,
} from "@/app/(app)/models/_components/capability-view";
import { formats } from "@/i18n/formats";
import { openRouterMediaModels } from "@/lib/gateway/upstreams/openrouter-models";
import { reportedCapabilityFields } from "@/lib/gateway/upstreams/provider-capabilities";
import { discoveredOf } from "@/lib/gateway/upstreams/provider-prices";
import { modelCapabilities, modelDetails, publicCapabilities, reportedCapabilities } from "@/lib/models/capabilities";
import type { CatalogFamilyView, CatalogGroupView } from "@/types/model-catalog";
import type { CapabilityEvidence, ModelCapabilities, ModelDetails } from "@/types/model-capabilities";
import type { ModelGroupView, ProviderOpt } from "@/types/models";

const root = fileURLToPath(new URL("../..", import.meta.url));

function claimed(model: CapabilityEvidence, names: string[] = ["acme/unknown"]): ModelCapabilities {
  return modelCapabilities([reportedCapabilities(model)], names);
}

function render(locale: string, element: ReactElement): string {
  const messages = { ModelCatalog: JSON.parse(readFileSync(path.join(root, "lang", locale, "ModelCatalog.json"), "utf8")) };
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      timeZone: "UTC",
      formats,
      messages,
      onError: (error) => {
        throw error;
      },
      children: element,
    }),
  );
}

test("reported modalities and parameters decide what a model can do", () => {
  const chat = { inputModalities: ["text", "image"], outputModalities: ["text"], parameters: ["tools", "reasoning", "seed"] };
  assert.deepEqual(claimed(chat), { reported: ["text", "vision", "tools", "reasoning"], guessed: [] });
  const cases: [string[], string[], string[]][] = [
    [["text", "image"], ["image"], ["image"]],
    [
      ["text", "image"],
      ["image", "text"],
      ["text", "vision", "image"],
    ],
    [["text", "image"], ["video"], ["video"]],
    [["text"], ["speech"], ["speech"]],
    [["text"], ["text", "audio"], ["text", "audio"]],
    [["audio"], ["transcription"], ["transcription"]],
    [["text", "image"], ["embeddings"], ["vision", "embedding"]],
    [["text"], ["rerank"], ["rerank"]],
    [["text"], ["decisions"], ["decisions"]],
  ];
  for (const [inputModalities, outputModalities, reported] of cases) {
    assert.deepEqual(claimed({ inputModalities, outputModalities, parameters: [] }), { reported, guessed: [] }, outputModalities.join());
  }
});

test("names only fill what the provider leaves open and stay marked as guesses", () => {
  assert.deepEqual(claimed({}, ["gpt-4o"]), { reported: [], guessed: ["text", "vision", "tools"] });
  assert.deepEqual(claimed({ inputModalities: ["text"], outputModalities: ["text"], parameters: [] }, ["gpt-4o"]), {
    reported: ["text"],
    guessed: [],
  });
  assert.deepEqual(claimed({ inputModalities: ["text", "image"] }, ["gpt-5.6"]), {
    reported: ["vision"],
    guessed: ["text", "tools", "reasoning"],
  });
  assert.deepEqual(claimed({}, ["my-team-model"]), { reported: [], guessed: [] });
  assert.deepEqual(claimed({}, ["mistral-ocr-2505"]), { reported: [], guessed: [] });
  const byName = (name: string) => claimed({}, [name]).guessed;
  assert.deepEqual(byName("text-embedding-3-large"), ["embedding"]);
  assert.deepEqual(byName("cohere-rerank-v3"), ["rerank"]);
  assert.deepEqual(byName("whisper-large-v3"), ["transcription"]);
  assert.deepEqual(byName("acme-tts"), ["speech"]);
  assert.deepEqual(byName("kling-v3"), ["video"]);
  assert.deepEqual(byName("sdxl-turbo"), ["image"]);
  assert.deepEqual(claimed({ outputModalities: ["hologram"] }, ["acme/x"]), { reported: [], guessed: [] });
});

test("a model with several providers claims only what none of them denies", () => {
  const both = [
    { outputModalities: ["text"], parameters: ["tools"] },
    { outputModalities: ["text"], parameters: ["seed"] },
  ];
  assert.deepEqual(modelCapabilities(both.map(reportedCapabilities), ["gpt-4o"]).reported, ["text"]);
  assert.deepEqual(modelCapabilities(both.map(reportedCapabilities), ["gpt-4o"]).guessed, ["vision"]);
  assert.deepEqual(modelCapabilities([reportedCapabilities(both[0]!), {}], ["x"]).reported, ["text", "tools"]);
  assert.deepEqual(
    publicCapabilities([
      { inputModalities: ["text", "image"], outputModalities: ["text"], parameters: ["tools", "seed"] },
      { inputModalities: ["text"], outputModalities: ["text"], parameters: ["seed"] },
      {},
    ]),
    { inputs: ["text"], outputs: ["text"], parameters: ["seed"], voices: [] },
  );
  assert.equal(publicCapabilities([{}]), null);
});

test("provider lists other than OpenRouter report flags of their own", () => {
  assert.deepEqual(reportedCapabilityFields({ id: "gpt-4o" }), {});
  assert.deepEqual(reportedCapabilityFields({ supported_parameters: ["tools", " seed ", "tools", 7] }), { parameters: ["tools", "seed"] });
  assert.deepEqual(reportedCapabilityFields({ capabilities: { completion_chat: true, function_calling: true, vision: false } }), {
    features: { text: true, vision: false, tools: true },
  });
  assert.deepEqual(
    reportedCapabilityFields({
      capabilities: { image_input: { supported: true }, thinking: { supported: false, types: {} }, batch: { supported: true } },
    }),
    { features: { vision: true, reasoning: false } },
  );
  assert.deepEqual(reportedCapabilityFields({ supported_reasoning_levels: [{ effort: "low" }] }), { features: { reasoning: true } });
  assert.deepEqual(reportedCapabilityFields({ thinking: true }), { features: { reasoning: true } });
  assert.deepEqual(claimed({ features: { tools: false } }, ["mistral-large-latest"]), { reported: [], guessed: ["text"] });
});

const SPEECH = {
  id: "google/gemini-2.5-flash-tts",
  input_modalities: [{ type: "text" }],
  output_modalities: [
    {
      type: "speech",
      supported_parameters: {
        voice: { type: "enum", values: ["Kore"] },
        response_format: { type: "enum", values: ["pcm", "wav"] },
        speed: { type: "range", min: 0.5, max: 2 },
      },
    },
  ],
};
const IMAGE = {
  id: "acme/painter",
  input_modalities: [{ type: "text" }, { type: "image", supported_inputs: { references: { type: "integer", min: 0, max: 10 } } }],
  output_modalities: [
    {
      type: "image",
      supported_parameters: {
        resolution: { type: "enum", values: ["1K", "2K"] },
        aspect_ratio: { type: "enum", values: ["1:1", "16:9"] },
        output_format: { type: "enum", values: ["png"] },
        n: { type: "integer", min: 1, max: 4 },
        size: { type: "unknown" },
      },
      streaming: false,
    },
  ],
};
const VIDEO = {
  id: "acme/motion",
  supported_sizes: ["1280x720"],
  supported_durations: [-1, 6, 5, 4],
  supported_frame_images: ["first_frame", "last_frame"],
  supported_qualities: null,
  generate_audio: true,
};

test("the OpenRouter media lists become one small shape", () => {
  const models = openRouterMediaModels([SPEECH, IMAGE, VIDEO, { id: "acme/plain" }]);
  assert.deepEqual(models.get(SPEECH.id), { formats: ["pcm", "wav"], speed: { min: 0.5, max: 2 } });
  assert.deepEqual(models.get(IMAGE.id), {
    formats: ["png"],
    aspectRatios: ["1:1", "16:9"],
    resolutions: ["1K", "2K"],
    maxImages: 4,
    maxReferences: 10,
    streaming: false,
  });
  assert.deepEqual(models.get(VIDEO.id), {
    sizes: ["1280x720"],
    durations: [4, 5, 6],
    frames: ["first_frame", "last_frame"],
    sound: true,
  });
  assert.equal(models.get("acme/plain"), null);
});

test("stored capabilities read back unchanged, older rows stay valid, and broken values are dropped", () => {
  const stored = {
    id: "a",
    inputModalities: ["text"],
    outputModalities: ["speech"],
    voices: Array.from({ length: 502 }, (_, index) => `voice-${index}`),
    parameters: [],
    features: { tools: false },
    media: openRouterMediaModels([SPEECH]).get(SPEECH.id),
  };
  const [read] = discoveredOf([stored]);
  assert.equal(read!.voices?.length, 502);
  assert.deepEqual([read!.parameters, read!.features, read!.media], [[], { tools: false }, stored.media]);
  assert.equal(JSON.stringify(discoveredOf(JSON.parse(JSON.stringify([read])))), JSON.stringify([read]));
  const [old] = discoveredOf([{ id: "gpt-4o", name: "GPT-4o" }]);
  assert.deepEqual(
    ["parameters", "features", "media"].filter((field) => field in old!),
    [],
  );
  const [broken] = discoveredOf([
    { id: "b", parameters: "tools", features: { tools: "yes", hack: true }, media: { formats: 7, maxImages: -1 } },
  ]);
  assert.deepEqual(
    ["parameters", "features", "media"].filter((field) => field in broken!),
    [],
  );
});

test("details come from the provider first and from the built-in list second", () => {
  const spoken = {
    inputModalities: ["text"],
    voices: Array.from({ length: 30 }, (_, index) => `v${index}`),
    media: { formats: ["wav", "pcm"] },
  };
  const details = modelDetails([spoken], ["acme/speaker"])!;
  assert.deepEqual([details.source, details.voiceCount, details.voices.length], ["provider", 30, 12]);
  const joint = modelDetails([spoken, { media: { formats: ["mp3", "wav"], maxImages: 2 } }], ["acme/speaker"])!;
  assert.deepEqual([joint.media.formats, joint.media.maxImages], [["wav"], 2]);
  assert.equal(modelDetails([], ["openai/tts-1"])?.source, "registry");
  assert.equal(modelDetails([{}], ["my-team-model"]), null);
});

function group(capabilities: ModelCapabilities, change: Partial<CatalogGroupView> = {}): CatalogGroupView {
  return {
    alias: "m",
    tag: "",
    vendor: "",
    displayName: "",
    state: "active",
    routing: "usable",
    autoRoutes: null,
    capabilities,
    details: null,
    entries: [],
    ...change,
  };
}

function family(role: CatalogFamilyView["role"], capabilities: ModelCapabilities): CatalogFamilyView {
  return { family: "m", vendor: "", displayName: "", role, variants: [group(capabilities)] };
}

test("the catalog filter offers and matches reported and guessed capabilities", () => {
  const speaker = family("media", { reported: ["speech"], guessed: [] });
  const chat = family("chat", { reported: ["text"], guessed: ["tools"] });
  assert.deepEqual(offeredCapabilities([speaker, chat]), ["text", "tools", "speech"]);
  assert.equal(hasCapability(chat.variants[0]!, "tools"), true);
  assert.equal(hasCapability(speaker.variants[0]!, "tools"), false);
  assert.equal(hasCapability(speaker.variants[0]!, ALL_CAPABILITIES), true);
  assert.deepEqual([speaker, chat].map(roleNeedsChip), [false, false]);
  assert.equal(roleNeedsChip(family("media", { reported: [], guessed: [] })), true);
  assert.equal(roleNeedsChip(family("ocr", { reported: ["text"], guessed: [] })), true);
});

test("a routed group shows capabilities only when all of its routes are known", () => {
  const deployment = (providerId: string | null, model: string) => ({ providerId, model });
  const routed = (...deployments: ReturnType<typeof deployment>[]) =>
    ({ alias: "team", displayName: "", deployments }) as unknown as ModelGroupView;
  const providers = [{ id: "p", capabilities: { "acme/x": { text: true, tools: true } } }] as unknown as ProviderOpt[];
  assert.deepEqual(routedCapabilities(routed(deployment("p", "acme/x")), providers), { reported: ["text", "tools"], guessed: [] });
  assert.equal(routedCapabilities(routed(deployment("p", "acme/x"), deployment("p", "acme/new")), providers), null);
  assert.deepEqual(routedCapabilities(routed(deployment(null, "gpt-4o")), providers)?.guessed, ["text", "vision", "tools"]);
  assert.equal(routedCapabilities(routed(), providers), null);
});

test("durations are shown as a range only when no second is missing", () => {
  assert.deepEqual(durationRange([4, 5, 6, 7]), { min: 4, max: 7 });
  assert.equal(durationRange([4, 6, 8]), null);
  assert.equal(durationRange([5, 6]), null);
  assert.equal(durationRange([]), null);
});

test("badges and details read well in both languages", () => {
  const capabilities: ModelCapabilities = { reported: ["text", "vision"], guessed: ["tools", "reasoning"] };
  const german = render("de", createElement(CapabilityBadges, { capabilities }));
  assert.match(german, /Bilder sehen/);
  assert.match(german, /Nach dem Namen vermutet: Werkzeuge, Nachdenken/);
  assert.match(render("en", createElement(CapabilityBadges, { capabilities })), /Guessed from the name: Tools, Reasoning/);
  assert.equal(render("en", createElement(CapabilityBadges, { capabilities: { reported: [], guessed: [] } })), "");
  assert.equal(render("en", createElement(CapabilityBadges, { capabilities: null })), "");

  const details: ModelDetails = {
    source: "provider",
    inputs: ["text", "image"],
    voices: ["Kore", "Puck"],
    voiceCount: 30,
    media: { durations: [4, 5, 6], frames: ["first_frame"], sound: false, speed: { min: 0.5, max: 2 }, maxImages: 4, sizes: [] },
  };
  const text = render("de", createElement(CapabilityDetails, { details })).replace(/<[^>]+>/g, " ");
  for (const part of ["Text, Bild", "Kore, Puck und 28 weitere", "4 bis 6 Sekunden", "Startbild", "Ohne Ton", "0,5- bis 2-fach"]) {
    assert.ok(text.includes(part), part);
  }
  assert.equal(text.includes("Größen"), false);
  assert.match(render("en", createElement(CapabilityDetails, { details: { ...details, source: "registry" } })), /built-in list/);
  assert.equal(render("en", createElement(CapabilityDetails, { details: null })), "");
});

test("a bulk action only reaches models that match the capability filter", () => {
  const reported: ModelCapabilities[] = [
    { reported: ["speech"], guessed: [] },
    { reported: ["text"], guessed: [] },
  ];
  const variants = [group(reported[0]!, { alias: "speaker" }), group(reported[1]!, { alias: "writer", routing: "none" })];
  const families = [{ ...family("chat", reported[0]!), variants }];
  const chosen = (capability: string, filter: "all" | "unrouted" = "all") => {
    const visible = visibleFamilies(families, filter, ALL_TAGS, ALL_ROLES, capability, "").flatMap((item) => item.variants);
    const view = selectionView(new Set(["speaker", "writer"]), visible, variants);
    return [targetsOf("delete", view.chosen).map((row) => row.alias), view.hidden];
  };
  assert.deepEqual(chosen("speech"), [["speaker"], 1]);
  assert.deepEqual(chosen(ALL_CAPABILITIES, "unrouted"), [["writer"], 1]);
  assert.deepEqual(chosen("speech", "unrouted"), [[], 2]);
  assert.deepEqual(chosen(ALL_CAPABILITIES), [["speaker", "writer"], 0]);
});
