// Harness stand-in for ui/app/data/stateClient.ts: the real stores over an in-memory state seeded with the settings captured with
// the data. Nothing is written anywhere. ?card=acme opens with the Acme Bourbon synthetic rate card already applied.
import fixture from "../../qa/fixtures/captured/fixture.json";
import acme from "../../ui/app/__tests__/fixtures/acme-bourbon.json";
import { makeStore, SETTINGS_KEY, type SettingsStore, type StateApi } from "../../ui/app/data/settings";
import { makeRateCardStore, type RateCardStore } from "../../ui/app/data/rateCardStore";
import { RATE_CARD_KEY, serializeActiveCard } from "../../ui/app/data/rateApply";
import { validateRateCardValue } from "../../ui/app/data/rateCard";
import { candidateTypes, matchDeterministic } from "../../ui/app/data/rateMatch";

const mem = new Map<string, string>([[SETTINGS_KEY, JSON.stringify((fixture as { settings: unknown }).settings)]]);
if (new URLSearchParams(window.location.search).get("card") === "acme") {
  const v = validateRateCardValue(acme);
  if (v.card) mem.set(RATE_CARD_KEY, serializeActiveCard({ version: 1, card: v.card, mapping: matchDeterministic(v.card, candidateTypes([])), appliedAt: "2026-12-03T15:00:00.000Z", appliedBy: "Example User", via: "app" }));
}
const api: StateApi = { get: (k) => Promise.resolve(mem.get(k) ?? null), set: (k, v) => { mem.set(k, v); return Promise.resolve(); } };
export const settingsStore: SettingsStore = makeStore(api, null);
export const rateCardStore: RateCardStore = makeRateCardStore({ ...api, remove: (k) => { mem.delete(k); return Promise.resolve(); } }, null);
