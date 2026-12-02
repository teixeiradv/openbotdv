import type { OwnMediaProviderId } from "@openbot/contracts/ipc";

export type OwnMediaKind = "image" | "video" | "audio";

export type OwnMediaAudioKind = "speech" | "music";

export type OwnMediaFields = {
  readonly [field: string]: string | number | boolean | readonly string[] | OwnMediaFields;
};

export interface OwnMediaInputImage {
  bytes: Uint8Array;
  mimeType: string;
}

export interface OwnMediaJob {
  prompt: string;
  aspect: string | null;
  duration: number | null;
  resolution: string | null;
  audio: boolean;
  voice: string | null;
  images: readonly string[];
}

export interface OwnMediaModel {
  id: string;
  provider: OwnMediaProviderId;
  kind: OwnMediaKind;
  audioKind?: OwnMediaAudioKind;
  name: string;
  maker: string;
  endpoint: string;
  imageEndpoint: string | null;
  maxImages: number;
  imageRequired: boolean;
  aspects: readonly string[];
  defaultAspect: string | null;
  durations: readonly number[];
  defaultDuration: number | null;
  resolutions: readonly string[];
  defaultResolution: string | null;
  sound: boolean;
  voices: readonly string[];
  defaultVoice: string | null;
  input: (job: OwnMediaJob) => OwnMediaFields;
}

const FLUX_SIZES: Readonly<Record<string, string>> = {
  "1:1": "square_hd",
  "4:3": "landscape_4_3",
  "16:9": "landscape_16_9",
  "3:4": "portrait_4_3",
  "9:16": "portrait_16_9",
};

const fluxInput = (job: OwnMediaJob): OwnMediaFields => ({
  prompt: job.prompt,
  image_size: FLUX_SIZES[job.aspect ?? "4:3"] ?? "landscape_4_3",
  num_images: 1,
});

const NANO_BANANA_ASPECTS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"];

const base: Omit<
  OwnMediaModel,
  "id" | "kind" | "audioKind" | "name" | "maker" | "endpoint" | "aspects" | "defaultAspect" | "input"
> = {
  provider: "fal",
  imageEndpoint: null,
  maxImages: 0,
  imageRequired: false,
  durations: [],
  defaultDuration: null,
  resolutions: [],
  defaultResolution: null,
  sound: false,
  voices: [],
  defaultVoice: null,
};

export const OWN_MEDIA_MODELS: readonly OwnMediaModel[] = [
  {
    ...base,
    id: "fal-ai/nano-banana",
    kind: "image",
    name: "Nano Banana",
    maker: "Google",
    endpoint: "fal-ai/nano-banana",
    imageEndpoint: "fal-ai/nano-banana/edit",
    maxImages: 4,
    aspects: NANO_BANANA_ASPECTS,
    defaultAspect: "1:1",
    input: (job) => ({
      prompt: job.prompt,
      num_images: 1,
      output_format: "png",
      ...(job.images.length > 0
        ? { image_urls: job.images, aspect_ratio: job.aspect ?? "auto" }
        : { aspect_ratio: job.aspect ?? "1:1" }),
    }),
  },
  {
    ...base,
    id: "fal-ai/flux/dev",
    kind: "image",
    name: "FLUX.1 [dev]",
    maker: "Black Forest Labs",
    endpoint: "fal-ai/flux/dev",
    aspects: Object.keys(FLUX_SIZES),
    defaultAspect: "4:3",
    input: fluxInput,
  },
  {
    ...base,
    id: "fal-ai/flux/schnell",
    kind: "image",
    name: "FLUX.1 [schnell]",
    maker: "Black Forest Labs",
    endpoint: "fal-ai/flux/schnell",
    aspects: Object.keys(FLUX_SIZES),
    defaultAspect: "4:3",
    input: fluxInput,
  },
  {
    ...base,
    id: "fal-ai/kling-video/v2.5-turbo/pro",
    kind: "video",
    name: "Kling 2.5 Turbo Pro",
    maker: "Kuaishou",
    endpoint: "fal-ai/kling-video/v2.5-turbo/pro/text-to-video",
    imageEndpoint: "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
    maxImages: 1,
    aspects: ["16:9", "9:16", "1:1"],
    defaultAspect: "16:9",
    durations: [5, 10],
    defaultDuration: 5,
    input: (job) => {
      const first = job.images[0];
      return {
        prompt: job.prompt,
        duration: String(job.duration ?? 5),
        ...(first === undefined ? { aspect_ratio: job.aspect ?? "16:9" } : { image_url: first }),
      };
    },
  },
  {
    ...base,
    id: "fal-ai/veo3.1/fast",
    kind: "video",
    name: "Veo 3.1 Fast",
    maker: "Google",
    endpoint: "fal-ai/veo3.1/fast",
    aspects: ["16:9", "9:16"],
    defaultAspect: "16:9",
    durations: [4, 6, 8],
    defaultDuration: 8,
    resolutions: ["720p", "1080p"],
    defaultResolution: "720p",
    sound: true,
    input: (job) => ({
      prompt: job.prompt,
      aspect_ratio: job.aspect ?? "16:9",
      duration: `${job.duration ?? 8}s`,
      resolution: job.resolution ?? "720p",
      generate_audio: job.audio,
    }),
  },
  {
    ...base,
    id: "fal-ai/bytedance/seedance/v1/pro",
    kind: "video",
    name: "Seedance 1.0 Pro",
    maker: "ByteDance",
    endpoint: "fal-ai/bytedance/seedance/v1/pro/text-to-video",
    aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    defaultAspect: "16:9",
    durations: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    defaultDuration: 5,
    resolutions: ["480p", "720p", "1080p"],
    defaultResolution: "720p",
    input: (job) => ({
      prompt: job.prompt,
      aspect_ratio: job.aspect ?? "16:9",
      duration: String(job.duration ?? 5),
      resolution: job.resolution ?? "720p",
    }),
  },
  {
    ...base,
    id: "fal-ai/minimax/speech-02-hd",
    kind: "audio",
    audioKind: "speech",
    name: "MiniMax Speech-02 HD",
    maker: "MiniMax",
    endpoint: "fal-ai/minimax/speech-02-hd",
    aspects: [],
    defaultAspect: null,
    voices: ["Wise_Woman"],
    defaultVoice: "Wise_Woman",
    input: (job) => ({
      text: job.prompt,
      voice_setting: { voice_id: job.voice ?? "Wise_Woman" },
      output_format: "url",
    }),
  },
  {
    ...base,
    id: "fal-ai/lyria2",
    kind: "audio",
    audioKind: "music",
    name: "Lyria 2",
    maker: "Google",
    endpoint: "fal-ai/lyria2",
    aspects: [],
    defaultAspect: null,
    input: (job) => ({ prompt: job.prompt }),
  },
];

export const OWN_MEDIA_DEFAULT_MODELS: Readonly<Record<"image" | "video" | OwnMediaAudioKind, string>> = {
  image: "fal-ai/nano-banana",
  video: "fal-ai/kling-video/v2.5-turbo/pro",
  speech: "fal-ai/minimax/speech-02-hd",
  music: "fal-ai/lyria2",
};

export function ownMediaModel(id: string): OwnMediaModel | undefined {
  return OWN_MEDIA_MODELS.find((model) => model.id === id);
}
