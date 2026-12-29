import type { CAPABILITIES } from "@/lib/models/capabilities";

export type Capability = (typeof CAPABILITIES)[number];

export type CapabilityFlags = Partial<Record<Capability, boolean>>;

export type SpeedRange = { min: number; max: number };

export type ModelMedia = {
  formats?: string[];
  sizes?: string[];
  aspectRatios?: string[];
  resolutions?: string[];
  qualities?: string[];
  durations?: number[];
  frames?: string[];
  maxImages?: number;
  maxReferences?: number;
  speed?: SpeedRange;
  sound?: boolean;
  streaming?: boolean;
};

export type CapabilityEvidence = {
  inputModalities?: string[];
  outputModalities?: string[];
  voices?: string[];
  parameters?: string[];
  features?: CapabilityFlags;
  media?: ModelMedia;
};

export type ModelCapabilities = { reported: Capability[]; guessed: Capability[] };

export type ModelDetails = {
  source: "provider" | "registry";
  inputs: string[];
  voices: string[];
  voiceCount: number;
  media: ModelMedia;
};

export type PublicCapabilities = {
  inputs: string[];
  outputs: string[];
  parameters: string[] | null;
  voices: string[];
};
