import type { OwnMediaDesktopApi, OwnMediaState } from "@openbot/contracts/ipc";

export function createMockOwnMedia(): OwnMediaDesktopApi {
  let state: OwnMediaState = { provider: "fal", keySaved: false, keyUnreadable: false, confirm: true };
  const current = () => ({ ...state });
  return {
    getState: async () => current(),
    saveKey: async () => {
      state = { ...state, keySaved: true };
      return current();
    },
    removeKey: async () => {
      state = { ...state, keySaved: false };
      return current();
    },
    checkKey: async () =>
      state.keySaved ? { status: "valid", balance: 12.5, currency: "USD" } : { status: "missing" },
    setConfirm: async ({ confirm }) => {
      state = { ...state, confirm };
      return current();
    },
  };
}
