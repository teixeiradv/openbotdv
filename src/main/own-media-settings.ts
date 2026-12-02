import type { OwnMediaKeyCheck, OwnMediaState } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { registerSecretValue } from "@openbot/logging";
import { Effect } from "effect";
import type { OwnMediaAccess, OwnMediaProvider } from "../backend/own-media/own-media-provider";
import { PreferenceStore } from "./preference-file";
import type { OpenBotSecretName, ProviderCredentialStore } from "./provider-credential-store";

export const OWN_MEDIA_PREFERENCE_FILE = "openbot-own-media-v1.json";

const FAL_KEY_SECRET: OpenBotSecretName = "openbot:own-media:fal";

interface OwnMediaPreference {
  confirm: boolean;
}

function decodePreference(parsed: unknown): OwnMediaPreference | null {
  return isDynamicRecord(parsed) && parsed.version === 1 && typeof parsed.confirm === "boolean"
    ? { confirm: parsed.confirm }
    : null;
}

export class OwnMediaSettings {
  readonly #preference: PreferenceStore<OwnMediaPreference>;
  readonly #credentials: Pick<ProviderCredentialStore, "secret" | "setSecrets" | "unreadable">;
  readonly #provider: OwnMediaProvider;

  constructor(options: {
    path: string;
    credentials: Pick<ProviderCredentialStore, "secret" | "setSecrets" | "unreadable">;
    provider: OwnMediaProvider;
  }) {
    this.#preference = new PreferenceStore({
      path: options.path,
      defaultValue: { confirm: true },
      decode: decodePreference,
    });
    this.#credentials = options.credentials;
    this.#provider = options.provider;
  }

  load() {
    return this.#preference.load();
  }

  readonly access: OwnMediaAccess = {
    key: () => this.#key(),
    confirm: () => this.#preference.get().confirm,
  };

  state(): OwnMediaState {
    return {
      provider: this.#provider.id,
      keySaved: this.#key() !== null,
      keyUnreadable: this.#credentials.unreadable(),
      confirm: this.#preference.get().confirm,
    };
  }

  readonly saveKey = Effect.fn("OwnMediaSettings.saveKey")(function* (this: OwnMediaSettings, key: string) {
    registerSecretValue(key);
    yield* this.#credentials.setSecrets([[FAL_KEY_SECRET, key]]);
    return this.state();
  });

  readonly removeKey = Effect.fn("OwnMediaSettings.removeKey")(function* (this: OwnMediaSettings) {
    yield* this.#credentials.setSecrets([[FAL_KEY_SECRET, null]]);
    return this.state();
  });

  readonly checkKey = Effect.fn("OwnMediaSettings.checkKey")(function* (this: OwnMediaSettings) {
    const key = this.#key();
    if (key === null) return { status: "missing" } satisfies OwnMediaKeyCheck;
    return yield* this.#provider.check(key);
  });

  readonly setConfirm = Effect.fn("OwnMediaSettings.setConfirm")(function* (this: OwnMediaSettings, confirm: boolean) {
    yield* this.#preference.set({ confirm });
    return this.state();
  });

  #key(): string | null {
    try {
      return this.#credentials.secret(FAL_KEY_SECRET);
    } catch {
      return null;
    }
  }
}
