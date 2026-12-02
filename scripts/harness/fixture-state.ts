// Harness stand-in for ui/app/data/stateClient.ts: the real settings store over an in-memory state seeded with the settings
// captured with the data. Nothing is written anywhere.
import fixture from "../../qa/fixtures/captured/fixture.json";
import { makeStore, SETTINGS_KEY, type SettingsStore, type StateApi } from "../../ui/app/data/settings";

const mem = new Map<string, string>([[SETTINGS_KEY, JSON.stringify((fixture as { settings: unknown }).settings)]]);
const api: StateApi = { get: (k) => Promise.resolve(mem.get(k) ?? null), set: (k, v) => { mem.set(k, v); return Promise.resolve(); } };
export const settingsStore: SettingsStore = makeStore(api, null);
