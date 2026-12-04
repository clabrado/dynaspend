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

// ---- Rate card store -------------------------------------------------------------------------------------------------------
// The card is stored as cross-user APP STATE (key dynaspend.ratecard.v1): it is environment-wide configuration that every user of
// the app must see, so user-app-states (per user) would be wrong. It never goes in the bundle or the repo.
import { deleteAppStateKey, makeRateCardStore, type RateCardStore } from "./rateCardStore";

export const rateCardStore: RateCardStore = makeRateCardStore(
  { ...appState, async remove(key) { await deleteAppStateKey(() => stateClient.deleteAppState({ key })); } },
  localApi(),
);
