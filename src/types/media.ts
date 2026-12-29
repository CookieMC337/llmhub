export type MediaModality = "image" | "audio" | "video";

export type MediaOperation =
  | "image.generation"
  | "image.edit"
  | "image.variation"
  | "audio.speech"
  | "audio.transcription"
  | "audio.translation"
  | "video.generation"
  | "video.remix";

export type MediaUnit = "image" | "second" | "character" | "request" | "input_token" | "output_token";

export type MediaTokenKind = "text" | "image" | "audio";

export type MediaRateMatch = { size?: string; quality?: string; resolution?: string; token?: MediaTokenKind };

export type MediaRate = { unit: MediaUnit; price: number; match?: MediaRateMatch };

export type MediaQuantity = { unit: MediaUnit; quantity: number; match?: MediaRateMatch };

export type MediaMeasure = { operation: MediaOperation; quantities: MediaQuantity[]; estimated?: boolean };

export type MediaPriceSource = "operator" | "reference" | "upstream" | "tokens" | "none";

export type MediaChargeLine = { unit: MediaUnit; quantity: number; price: number; cost: number; match?: MediaRateMatch };

export type MediaCapture = {
  modality: MediaModality;
  operation: MediaOperation;
  source: MediaPriceSource;
  estimated: boolean;
  currency: "USD";
  lines: MediaChargeLine[];
  purchase: number;
  listed: number;
  markupPercent: number;
  cost: number;
};

export type MediaCharge = {
  modality: MediaModality;
  operation: MediaOperation;
  source: MediaPriceSource;
  estimated: boolean;
  lines: MediaChargeLine[];
  purchase: number | null;
  listed: number | null;
};

export type MediaRoute = {
  operation: MediaOperation;
  modality: MediaModality;
  method: "POST";
  path: string;
  summary: string;
  streaming: boolean;
  async: boolean;
};

export type MediaCapabilities = {
  inputs: string[];
  outputs: string[];
  sizes: string[];
  qualities: string[];
  formats: string[];
  voices: string[];
  durations: number[];
  resolutions: string[];
  maxImages: number | null;
  maxInputCharacters: number | null;
  streaming: boolean;
  aspectRatios?: string[];
  frames?: string[];
  sound?: boolean;
};

export type MediaModelSpec = {
  id: string;
  pattern: RegExp;
  modality: MediaModality;
  operations: MediaOperation[];
  capabilities: MediaCapabilities;
  rates: MediaRate[];
  asOf: string;
  defaults: MediaRateMatch & { seconds?: number };
  estimated?: boolean;
};

export type MediaIndexedBy = "registry" | "provider" | "name";

export type MediaCatalogPricing = {
  source: "operator" | "reference" | "none";
  asOf: string;
  estimated: boolean;
  rates: MediaRate[];
  referenceRates: MediaRate[];
};

export type MediaCatalogProvider = { providerId: string; name: string; kind: string; model: string };

export type MediaCatalogModel = {
  alias: string;
  displayName: string;
  vendor: string;
  enabled: boolean;
  modality: MediaModality;
  operations: MediaOperation[];
  indexedBy: MediaIndexedBy;
  capabilities: MediaCapabilities;
  pricing: MediaCatalogPricing;
  providers: MediaCatalogProvider[];
};

export type MediaCatalogRoute = MediaRoute & { models: string[] };

export type MediaCatalog = {
  revision: string;
  generatedAt: string;
  currency: "USD";
  routes: MediaCatalogRoute[];
  models: MediaCatalogModel[];
};
