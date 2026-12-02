import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  type ImageGenerationAspectRatio,
  type ImageGenerationInfo,
  imageAspectRatioOf,
  imagePixelSizeText,
  type VideoGenerationInfo,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Result } from "effect";
import { z } from "zod";
import { imageSizeOfBytes } from "../image-size";
import {
  OWN_MEDIA_DEFAULT_MODELS,
  OWN_MEDIA_MODELS,
  type OwnMediaAudioKind,
  type OwnMediaInputImage,
  type OwnMediaJob,
  type OwnMediaKind,
  type OwnMediaModel,
  ownMediaModel,
} from "../own-media/own-media-models";
import type { OwnMediaAccess, OwnMediaFailed, OwnMediaOutput, OwnMediaProvider } from "../own-media/own-media-provider";
import type { DynamicToolResult } from "../protocol";
import { generatedImageName, generatedVideoName } from "./image-generation";
import type { ImageFitter } from "./image-reader";
import { openBotToolFailure, openBotToolResult } from "./routine-tools";

const LIST_MEDIA_MODELS_TOOL = "list_media_models";
const GENERATE_IMAGE_TOOL = "generate_image";
const GENERATE_VIDEO_TOOL = "generate_video";
const GENERATE_AUDIO_TOOL = "generate_audio";

export const OWN_MEDIA_TOOL_NAMES: ReadonlySet<string> = new Set([
  LIST_MEDIA_MODELS_TOOL,
  GENERATE_IMAGE_TOOL,
  GENERATE_VIDEO_TOOL,
  GENERATE_AUDIO_TOOL,
]);

export const OWN_MEDIA_INPUT_LIMIT_BYTES = 10 * 1024 * 1024;
export const OWN_MEDIA_INPUT_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];

const OWN_MEDIA_PROMPT_LIMIT = 5000;
const OWN_MEDIA_IMAGE_LIMIT = 4;

const localPath = z.string().trim().min(1).max(INPUT_LIMITS.path);
const modelId = z.string().trim().min(1).max(120);
const specValue = z.string().trim().min(1).max(16);
const prompt = z.string().trim().min(1).max(OWN_MEDIA_PROMPT_LIMIT);

const listMediaModelsToolSchema = z.strictObject({
  kind: z.enum(["image", "video", "audio"]).optional(),
});

const generateImageToolSchema = z.strictObject({
  prompt: prompt.describe("What the image shows, in detail."),
  model: modelId.describe("An id from list_media_models. Omit for the default.").optional(),
  aspect: specValue.describe('Such as "16:9". Omit for the model default.').optional(),
  images: z
    .array(localPath)
    .max(OWN_MEDIA_IMAGE_LIMIT)
    .describe("Local PNG, JPEG or WebP pictures to edit or use as references.")
    .optional(),
});

const generateVideoToolSchema = z.strictObject({
  prompt: prompt.describe("Subject, motion, camera and sound."),
  model: modelId.describe("An id from list_media_models. Omit for the default.").optional(),
  aspect: specValue.describe('Such as "16:9". Omit for the model default.').optional(),
  duration: z.number().int().min(1).max(60).describe("Seconds, from the model durations.").optional(),
  resolution: specValue.describe("Omit for the model default.").optional(),
  audio: z.boolean().describe("False for a silent video, when the model makes sound. Default true.").optional(),
  image: localPath.describe("A local picture for the first frame (image to video).").optional(),
});

const generateAudioToolSchema = z.strictObject({
  prompt: prompt.describe("For speech: the exact words to say. For music: the style, mood and instruments."),
  type: z.enum(["speech", "music"]).describe("speech (text to speech) or music. Default speech.").optional(),
  model: modelId.describe("An id from list_media_models. Omit for the default.").optional(),
  voice: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,64}$/u)
    .describe("A voice id of the speech model, such as its defaultVoice from list_media_models.")
    .optional(),
});

const PAID_RULE =
  "It runs on fal.ai and the user's own fal.ai API key pays for it; OpenBot asks the user first when the user turned that on, so do not ask for approval yourself.";

const OWN_TOOL_RULE =
  "Use it when you have no such tool of your own, or when the user names a model that your own tool cannot make.";

export const OWN_MEDIA_TOOL_DEFINITIONS = [
  {
    name: LIST_MEDIA_MODELS_TOOL,
    description:
      "List the fal.ai models of generate_image, generate_video and generate_audio with their options, the default model of each kind, and keySaved: false when the user has not added a fal.ai key yet.",
    shape: listMediaModelsToolSchema.shape,
  },
  {
    name: GENERATE_IMAGE_TOOL,
    description: `Make one image from a prompt, or edit local pictures, and show it in the chat. ${OWN_TOOL_RULE} ${PAID_RULE} Do not repeat the image. The result gives the saved file in the media folder of your workspace.`,
    shape: generateImageToolSchema.shape,
  },
  {
    name: GENERATE_VIDEO_TOOL,
    description: `Make one video from a prompt, or from a local picture as the first frame, and show it in the chat. ${OWN_TOOL_RULE} It can take some minutes. ${PAID_RULE} Do not repeat the video.`,
    shape: generateVideoToolSchema.shape,
  },
  {
    name: GENERATE_AUDIO_TOOL,
    description: `Make speech from text (text to speech) or a piece of music, and show it in the chat. ${OWN_TOOL_RULE} ${PAID_RULE} Do not repeat the audio.`,
    shape: generateAudioToolSchema.shape,
  },
];

export interface OwnMediaShown {
  bytes: Uint8Array;
  name: string;
  mimeType: string;
  itemType: "image_generation" | "video_generation" | "agent_attachment";
  imageGeneration?: ImageGenerationInfo;
  videoGeneration?: VideoGenerationInfo;
}

export class OwnMediaToolInputFailed extends Error {}

interface OwnMediaToolCall {
  tool: string;
  arguments: unknown;
  readInputs: (paths: readonly string[]) => Effect.Effect<readonly OwnMediaInputImage[], OwnMediaToolInputFailed>;
  approve: (reason: string) => Effect.Effect<boolean>;
  show: (media: OwnMediaShown) => Effect.Effect<string | null, OwnMediaToolInputFailed>;
}

interface OwnMediaToolsOptions {
  access: OwnMediaAccess;
  provider: OwnMediaProvider;
  fitImage: ImageFitter | null;
}

interface Planned {
  model: OwnMediaModel;
  job: Omit<OwnMediaJob, "images">;
  paths: readonly string[];
}

interface Asked {
  prompt: string;
  model?: string | undefined;
  aspect?: string | undefined;
  duration?: number | undefined;
  resolution?: string | undefined;
  audio?: boolean | undefined;
  voice?: string | undefined;
  paths: readonly string[];
}

const failure = (message: string) => openBotToolFailure(message);

function listedModel(model: OwnMediaModel) {
  return {
    id: model.id,
    kind: model.kind,
    ...(model.audioKind === undefined ? {} : { type: model.audioKind }),
    name: model.name,
    maker: model.maker,
    ...(model.aspects.length > 0 ? { aspects: model.aspects, defaultAspect: model.defaultAspect } : {}),
    ...(model.durations.length > 0 ? { durations: model.durations, defaultDuration: model.defaultDuration } : {}),
    ...(model.resolutions.length > 0
      ? { resolutions: model.resolutions, defaultResolution: model.defaultResolution }
      : {}),
    ...(model.kind === "video" ? { sound: model.sound } : {}),
    ...(model.voices.length > 0 ? { voices: model.voices, defaultVoice: model.defaultVoice } : {}),
    pictures: model.maxImages,
  };
}

function oneOf(name: string, values: readonly (string | number)[]): string {
  return `${name} must be one of: ${values.join(", ")}.`;
}

function planned(kind: OwnMediaKind, audioKind: OwnMediaAudioKind | null, asked: Asked): Planned | string {
  const defaultId = OWN_MEDIA_DEFAULT_MODELS[kind === "audio" ? (audioKind ?? "speech") : kind];
  const id = asked.model ?? defaultId;
  const model = ownMediaModel(id);
  if (!model || model.kind !== kind)
    return `${id} is not a ${kind} model. Call ${LIST_MEDIA_MODELS_TOOL} for the model ids.`;
  if (audioKind !== null && model.audioKind !== audioKind)
    return `${model.id} makes ${model.audioKind ?? "audio"}, not ${audioKind}. Call ${LIST_MEDIA_MODELS_TOOL}.`;
  if (asked.paths.length > model.maxImages)
    return model.maxImages === 0
      ? `${model.id} takes no pictures. Call ${LIST_MEDIA_MODELS_TOOL} for a model that does.`
      : `${model.id} takes at most ${model.maxImages} pictures.`;
  if (asked.aspect !== undefined && !model.aspects.includes(asked.aspect)) return oneOf("aspect", model.aspects);
  if (asked.duration !== undefined && !model.durations.includes(asked.duration))
    return model.durations.length === 0
      ? `${model.id} takes no duration.`
      : `${oneOf("duration", model.durations)} Seconds.`;
  if (asked.resolution !== undefined && !model.resolutions.includes(asked.resolution))
    return model.resolutions.length === 0 ? `${model.id} takes no resolution.` : oneOf("resolution", model.resolutions);
  if (asked.voice !== undefined && model.voices.length === 0) return `${model.id} takes no voice.`;
  return {
    model,
    paths: asked.paths,
    job: {
      prompt: asked.prompt,
      aspect: asked.paths.length > 0 && asked.aspect === undefined ? null : (asked.aspect ?? model.defaultAspect),
      duration: asked.duration ?? model.defaultDuration,
      resolution: asked.resolution ?? model.defaultResolution,
      audio: model.sound && asked.audio !== false,
      voice: asked.voice ?? model.defaultVoice,
    },
  };
}

function failureText(failed: OwnMediaFailed): string {
  switch (failed.reason) {
    case "no_key":
      return sourceText("error.agent.ownMediaNoKey");
    case "invalid_key":
      return sourceText("error.agent.ownMediaInvalidKey");
    case "balance":
      return sourceText("error.agent.ownMediaNoBalance");
    case "timeout":
      return sourceText("error.agent.ownMediaTimeout");
    case "too_large":
      return sourceText("error.agent.ownMediaTooLarge");
    case "provider":
      return failed.detail === null
        ? sourceText("error.agent.ownMediaFailed")
        : sourceText("error.agent.ownMediaProviderFailed", { reason: failed.detail });
    case "network":
    case "download":
      return sourceText("error.agent.ownMediaFailed");
  }
}

function aspectRatioOf(aspect: string | null, fallback: ImageGenerationAspectRatio): ImageGenerationAspectRatio {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect ?? "");
  const width = Number(match?.[1] ?? 0);
  const height = Number(match?.[2] ?? 0);
  return width > 0 && height > 0 ? imageAspectRatioOf({ width, height }) : fallback;
}

function extensionOf(mimeType: string): string {
  const subtype =
    mimeType
      .split("/")[1]
      ?.replace(/[^a-z0-9]/giu, "")
      .slice(0, 8) ?? "";
  if (subtype === "mpeg") return "mp3";
  if (subtype === "jpeg") return "jpg";
  return subtype || "bin";
}

function dataUri(image: OwnMediaInputImage): string {
  return `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`;
}

function approvalReason(model: OwnMediaModel): string {
  const name = `${model.name} (${model.maker})`;
  if (model.kind === "image") return sourceText("status.agent.ownMediaImageApproval", { model: name });
  if (model.kind === "video") return sourceText("status.agent.ownMediaVideoApproval", { model: name });
  return sourceText("status.agent.ownMediaAudioApproval", { model: name });
}

function shownMedia(plan: Planned, output: OwnMediaOutput): OwnMediaShown {
  const { model, job } = plan;
  const extension = extensionOf(output.mimeType);
  if (model.kind === "image") {
    const size = imageSizeOfBytes(output.bytes);
    return {
      bytes: output.bytes,
      mimeType: output.mimeType,
      name: generatedImageName(`image.${extension}`),
      itemType: "image_generation",
      imageGeneration: {
        prompt: job.prompt,
        resolution: size ? imagePixelSizeText(size) : "",
        aspectRatio: size ? imageAspectRatioOf(size) : aspectRatioOf(job.aspect, "square"),
      },
    };
  }
  if (model.kind === "video")
    return {
      bytes: output.bytes,
      mimeType: output.mimeType,
      name: generatedVideoName(`video.${extension}`, job.prompt),
      itemType: "video_generation",
      videoGeneration: {
        prompt: job.prompt,
        aspectRatio: aspectRatioOf(job.aspect, "landscape"),
        ...(job.duration === null ? {} : { durationSeconds: job.duration }),
        ...(job.resolution === null ? {} : { resolution: job.resolution }),
      },
    };
  const stem = model.audioKind === "music" ? "generated-music" : "generated-speech";
  return { bytes: output.bytes, mimeType: output.mimeType, name: `${stem}.${extension}`, itemType: "agent_attachment" };
}

export class OwnMediaTools {
  readonly #options: OwnMediaToolsOptions;

  constructor(options: OwnMediaToolsOptions) {
    this.#options = options;
  }

  readonly handle = Effect.fn("OwnMediaTools.handle")(function* (this: OwnMediaTools, call: OwnMediaToolCall) {
    if (call.tool === LIST_MEDIA_MODELS_TOOL) return this.#list(call);
    const asked = this.#asked(call);
    if (typeof asked === "string") return failure(asked);
    const plan = planned(asked.kind, asked.audioKind, asked.asked);
    if (typeof plan === "string") return failure(plan);
    const key = this.#options.access.key();
    if (key === null) return failure(sourceText("error.agent.ownMediaNoKey"));
    const read = yield* Effect.result(call.readInputs(plan.paths));
    if (Result.isFailure(read)) return failure(read.failure.message);
    if (this.#options.access.confirm()) {
      const accepted = yield* call.approve(approvalReason(plan.model));
      if (!accepted) return failure(sourceText("error.agent.ownMediaDeclined"));
    }
    const made = yield* Effect.result(
      this.#options.provider.generate(key, plan.model, { ...plan.job, images: read.success.map(dataUri) }),
    );
    if (Result.isFailure(made)) return failure(failureText(made.failure));
    const shown = yield* Effect.result(call.show(shownMedia(plan, made.success)));
    if (Result.isFailure(shown)) return failure(sourceText("error.agent.ownMediaNotSaved"));
    const file = shown.success === null ? {} : { file: shown.success };
    const summary = {
      status: "shown",
      provider: this.#options.provider.id,
      model: plan.model.id,
      ...(plan.job.aspect === null || plan.model.kind === "audio" ? {} : { aspect: plan.job.aspect }),
      ...(plan.model.kind === "video" && plan.job.duration !== null ? { duration: plan.job.duration } : {}),
      ...file,
    };
    if (plan.model.kind !== "image") return openBotToolResult(summary);
    return this.#imageResult(summary, made.success.bytes);
  }).bind(this);

  #asked(call: OwnMediaToolCall): { kind: OwnMediaKind; audioKind: OwnMediaAudioKind | null; asked: Asked } | string {
    if (call.tool === GENERATE_IMAGE_TOOL) {
      const parsed = generateImageToolSchema.safeParse(call.arguments, { reportInput: true });
      if (!parsed.success) return z.prettifyError(parsed.error);
      const { images, ...rest } = parsed.data;
      return { kind: "image", audioKind: null, asked: { ...rest, paths: images ?? [] } };
    }
    if (call.tool === GENERATE_VIDEO_TOOL) {
      const parsed = generateVideoToolSchema.safeParse(call.arguments, { reportInput: true });
      if (!parsed.success) return z.prettifyError(parsed.error);
      const { image, ...rest } = parsed.data;
      return { kind: "video", audioKind: null, asked: { ...rest, paths: image === undefined ? [] : [image] } };
    }
    const parsed = generateAudioToolSchema.safeParse(call.arguments, { reportInput: true });
    if (!parsed.success) return z.prettifyError(parsed.error);
    const { type, ...rest } = parsed.data;
    const chosen = rest.model === undefined ? undefined : ownMediaModel(rest.model);
    return {
      kind: "audio",
      audioKind: type ?? chosen?.audioKind ?? "speech",
      asked: { ...rest, paths: [] },
    };
  }

  #list(call: OwnMediaToolCall): DynamicToolResult {
    const parsed = listMediaModelsToolSchema.safeParse(call.arguments ?? {}, { reportInput: true });
    if (!parsed.success) return failure(z.prettifyError(parsed.error));
    const kind = parsed.data.kind;
    return openBotToolResult({
      provider: this.#options.provider.id,
      keySaved: this.#options.access.key() !== null,
      askBeforeMaking: this.#options.access.confirm(),
      defaultModels: OWN_MEDIA_DEFAULT_MODELS,
      models: OWN_MEDIA_MODELS.filter((model) => kind === undefined || model.kind === kind).map(listedModel),
    });
  }

  #imageResult(summary: { status: string }, bytes: Uint8Array): DynamicToolResult {
    const size = imageSizeOfBytes(bytes);
    const text = JSON.stringify({ ...summary, ...(size ?? {}) });
    const fitted = this.#options.fitImage?.(bytes);
    if (!fitted || typeof fitted === "string")
      return { success: true, contentItems: [{ type: "inputText", text }] } satisfies DynamicToolResult;
    return {
      success: true,
      contentItems: [
        { type: "inputText", text },
        { type: "inputImage", imageUrl: fitted.dataUrl },
      ],
    } satisfies DynamicToolResult;
  }
}
