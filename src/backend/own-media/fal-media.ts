import { ATTACHMENT_LIMITS } from "@openbot/contracts/input-limits";
import type { OwnMediaKeyCheck } from "@openbot/contracts/ipc";
import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Duration, Effect } from "effect";
import { readLimitedBody } from "../limited-body";
import type { OwnMediaJob, OwnMediaKind, OwnMediaModel } from "./own-media-models";
import { type OwnMediaFailed, type OwnMediaOutput, type OwnMediaProvider, ownMediaFailed } from "./own-media-provider";

const QUEUE_ORIGIN = "https://queue.fal.run";
const BILLING_URL = "https://api.fal.ai/v1/account/billing?expand=credits";
const KEY_PROBE_URL = `${QUEUE_ORIGIN}/fal-ai/flux/requests/00000000-0000-0000-0000-000000000000/status`;
const MEDIA_HOST_SUFFIXES = ["fal.media", "fal.run", "fal.ai"];
const REASON_LIMIT = 300;
const DOWNLOAD_REDIRECTS = 3;

const DEADLINE: Readonly<Record<OwnMediaKind, Duration.Duration>> = {
  image: Duration.minutes(5),
  video: Duration.minutes(20),
  audio: Duration.minutes(10),
};

const POLL: Readonly<Record<OwnMediaKind, Duration.Duration>> = {
  image: Duration.seconds(2),
  video: Duration.seconds(5),
  audio: Duration.seconds(3),
};

const REQUEST_DEADLINE = Duration.seconds(60);
const DOWNLOAD_DEADLINE = Duration.minutes(5);
const CHECK_DEADLINE = Duration.seconds(20);

const FALLBACK_TYPES: Readonly<Record<OwnMediaKind, string>> = {
  image: "image/png",
  video: "video/mp4",
  audio: "audio/mpeg",
};

function recordOf(value: unknown): DynamicRecord | null {
  return isDynamicRecord(value) ? value : null;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function shortReason(value: string | null): string | null {
  if (value === null) return null;
  const text = value.replace(/\s+/gu, " ").trim();
  if (!text) return null;
  return text.length > REASON_LIMIT ? `${text.slice(0, REASON_LIMIT - 1)}…` : text;
}

function parseBody(text: string): DynamicRecord | null {
  try {
    return recordOf(JSON.parse(text));
  } catch {
    return null;
  }
}

function errorReason(body: DynamicRecord | null, text: string): string | null {
  if (body) {
    const detail = body.detail;
    if (typeof detail === "string") return shortReason(detail);
    if (Array.isArray(detail)) {
      const first = recordOf(detail[0]);
      const message = textOf(first?.msg);
      if (message) return shortReason(message);
    }
    const nested = recordOf(body.error);
    const nestedMessage = textOf(nested?.message);
    if (nestedMessage) return shortReason(nestedMessage);
    const message = textOf(body.error) ?? textOf(body.message);
    if (message) return shortReason(message);
  }
  return shortReason(text);
}

function isQueueUrl(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  return new URL(value).origin === QUEUE_ORIGIN;
}

function isMediaUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.protocol !== "https:") return false;
  return MEDIA_HOST_SUFFIXES.some((suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`));
}

const balanceText = /balance|locked|exhausted|insufficient|payment|billing/iu;

function httpFailure(status: number, body: DynamicRecord | null, text: string): OwnMediaFailed {
  const reason = errorReason(body, text);
  if (status === 401) return ownMediaFailed("invalid_key", reason);
  if (status === 402 || (status === 403 && reason !== null && balanceText.test(reason)))
    return ownMediaFailed("balance", reason);
  if (status === 403) return ownMediaFailed("invalid_key", reason);
  return ownMediaFailed("provider", reason);
}

interface FalAnswer {
  status: number;
  body: DynamicRecord | null;
  text: string;
}

const call = Effect.fnUntraced(function* (
  url: string,
  key: string,
  init: { method: "GET" | "POST" | "PUT"; body?: string },
) {
  return yield* Effect.tryPromise({
    try: async (signal): Promise<FalAnswer> => {
      const response = await fetch(url, {
        method: init.method,
        signal,
        redirect: "error",
        headers: {
          Authorization: `Key ${key}`,
          Accept: "application/json",
          ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(init.body === undefined ? {} : { body: init.body }),
      });
      const text = await response.text();
      return { status: response.status, body: parseBody(text), text };
    },
    catch: () => ownMediaFailed("network", null),
  }).pipe(
    Effect.timeoutOrElse({ duration: REQUEST_DEADLINE, orElse: () => Effect.fail(ownMediaFailed("timeout", null)) }),
  );
});

interface QueuedRequest {
  statusUrl: string;
  responseUrl: string;
  cancelUrl: string | null;
}

const submit = Effect.fnUntraced(function* (key: string, endpoint: string, input: string) {
  const answer = yield* call(`${QUEUE_ORIGIN}/${endpoint}`, key, { method: "POST", body: input });
  if (answer.status < 200 || answer.status >= 300) return yield* httpFailure(answer.status, answer.body, answer.text);
  const statusUrl = answer.body?.status_url;
  const responseUrl = answer.body?.response_url;
  const cancelUrl = answer.body?.cancel_url;
  if (!isQueueUrl(statusUrl) || !isQueueUrl(responseUrl)) return yield* ownMediaFailed("provider", null);
  return { statusUrl, responseUrl, cancelUrl: isQueueUrl(cancelUrl) ? cancelUrl : null } satisfies QueuedRequest;
});

const cancel = (key: string, queued: QueuedRequest) =>
  queued.cancelUrl === null ? Effect.void : call(queued.cancelUrl, key, { method: "PUT" }).pipe(Effect.ignore);

const waitForResult = Effect.fnUntraced(function* (key: string, queued: QueuedRequest, kind: OwnMediaKind) {
  for (;;) {
    const answer = yield* call(queued.statusUrl, key, { method: "GET" });
    if (answer.status !== 200 && answer.status !== 202)
      return yield* httpFailure(answer.status, answer.body, answer.text);
    const status = answer.body?.status;
    if (status === "COMPLETED") {
      const failure = textOf(answer.body?.error);
      if (failure) return yield* ownMediaFailed("provider", shortReason(failure));
      break;
    }
    if (status !== "IN_QUEUE" && status !== "IN_PROGRESS") return yield* ownMediaFailed("provider", null);
    yield* Effect.sleep(POLL[kind]);
  }
  const result = yield* call(queued.responseUrl, key, { method: "GET" });
  if (result.status !== 200) return yield* httpFailure(result.status, result.body, result.text);
  if (!result.body) return yield* ownMediaFailed("provider", null);
  return result.body;
});

interface OutputFile {
  url: string;
  mimeType: string | null;
}

function fileOf(value: unknown): OutputFile | null {
  const file = recordOf(value);
  const url = textOf(file?.url);
  return url ? { url, mimeType: textOf(file?.content_type) } : null;
}

function outputFile(body: DynamicRecord, kind: OwnMediaKind): OutputFile | null {
  if (kind === "image") {
    const images = body.images;
    return (Array.isArray(images) ? fileOf(images[0]) : null) ?? fileOf(body.image);
  }
  return fileOf(kind === "video" ? body.video : body.audio);
}

const download = Effect.fnUntraced(function* (file: OutputFile, kind: OwnMediaKind) {
  const { response, bytes } = yield* Effect.gen(function* () {
    let address = file.url;
    for (let hop = 0; hop <= DOWNLOAD_REDIRECTS; hop += 1) {
      if (!isMediaUrl(address)) return yield* ownMediaFailed("download", null);
      const next = address;
      const answer = yield* Effect.tryPromise({
        try: (signal) => fetch(next, { signal, redirect: "manual" }),
        catch: () => ownMediaFailed("download", null),
      });
      const location = answer.status >= 300 && answer.status < 400 ? answer.headers.get("location") : null;
      if (!location) {
        if (!answer.ok) return yield* ownMediaFailed("download", null);
        const body = yield* readLimitedBody(answer, ATTACHMENT_LIMITS.fileBytes, (reason) =>
          ownMediaFailed(reason === "too-large" ? "too_large" : "download", null),
        );
        return { response: answer, bytes: new Uint8Array(body) };
      }
      yield* Effect.promise(() => answer.body?.cancel().catch(() => undefined) ?? Promise.resolve());
      address = URL.canParse(location, next) ? new URL(location, next).href : "";
    }
    return yield* ownMediaFailed("download", null);
  }).pipe(
    Effect.timeoutOrElse({ duration: DOWNLOAD_DEADLINE, orElse: () => Effect.fail(ownMediaFailed("timeout", null)) }),
  );
  if (bytes.byteLength === 0) return yield* ownMediaFailed("download", null);
  const header = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const declared = file.mimeType?.toLowerCase() ?? "";
  const mimeType = [declared, header].find((type) => type.startsWith(`${kind}/`)) ?? FALLBACK_TYPES[kind];
  return { bytes, mimeType } satisfies OwnMediaOutput;
});

function inputJson(model: OwnMediaModel, job: OwnMediaJob): string {
  return JSON.stringify(model.input(job));
}

const generate = Effect.fn("FalMedia.generate")(function* (key: string, model: OwnMediaModel, job: OwnMediaJob) {
  const endpoint = job.images.length > 0 && model.imageEndpoint !== null ? model.imageEndpoint : model.endpoint;
  const queued = yield* submit(key, endpoint, inputJson(model, job));
  const body = yield* waitForResult(key, queued, model.kind).pipe(
    Effect.timeoutOrElse({
      duration: DEADLINE[model.kind],
      orElse: () => cancel(key, queued).pipe(Effect.andThen(Effect.fail(ownMediaFailed("timeout", null)))),
    }),
    Effect.onInterrupt(() => cancel(key, queued)),
  );
  const file = outputFile(body, model.kind);
  if (!file) return yield* ownMediaFailed("provider", null);
  return yield* download(file, model.kind);
});

const checkCall = (url: string, key: string) =>
  call(url, key, { method: "GET" }).pipe(
    Effect.timeoutOrElse({ duration: CHECK_DEADLINE, orElse: () => Effect.fail(ownMediaFailed("timeout", null)) }),
    Effect.result,
  );

const check = Effect.fn("FalMedia.check")(function* (key: string) {
  const probe = yield* checkCall(KEY_PROBE_URL, key);
  if (probe._tag === "Failure") return { status: "failed", reason: probe.failure.reason } satisfies OwnMediaKeyCheck;
  const { status: probeStatus } = probe.success;
  if (httpFailure(probeStatus, probe.success.body, probe.success.text).reason === "balance")
    return { status: "valid", balance: 0, currency: null } satisfies OwnMediaKeyCheck;
  if (probeStatus === 401 || probeStatus === 403) return { status: "invalid" } satisfies OwnMediaKeyCheck;
  if (probeStatus >= 500) return { status: "failed", reason: `http_${probeStatus}` } satisfies OwnMediaKeyCheck;
  const billing = yield* checkCall(BILLING_URL, key);
  if (billing._tag === "Failure" || billing.success.status !== 200)
    return { status: "valid", balance: null, currency: null } satisfies OwnMediaKeyCheck;
  const credits = recordOf(billing.success.body?.credits);
  const balance = credits?.current_balance;
  return {
    status: "valid",
    balance: typeof balance === "number" && Number.isFinite(balance) ? balance : null,
    currency: textOf(credits?.currency),
  } satisfies OwnMediaKeyCheck;
});

export const FAL_MEDIA_PROVIDER: OwnMediaProvider = {
  id: "fal",
  generate,
  check,
};
