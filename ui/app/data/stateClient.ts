// The real storage backends. Kept apart from settings.ts so the logic there has no SDK import and tests need no mocks.
import { stateClient, isNotFound } from "@dynatrace-sdk/client-state";
import { makeStore, type LocalApi, type SettingsStore, type StateApi } from "./settings";

const appState: StateApi = {
  async get(key) {
    try { return (await stateClient.getAppState({ key })).value; } catch (e) { if (isNotFound(e)) return null; throw e; }
  },
  async set(key, value) { await stateClient.setAppState({ key, body: { value } }); },
};

function localApi(): LocalApi | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

export const settingsStore: SettingsStore = makeStore(appState, localApi());
