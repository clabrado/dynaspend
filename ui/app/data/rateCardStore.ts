// Rate card storage logic, with no SDK import so tests need no mocks. The real backends are wired in stateClient.ts.
import { parseActiveCard, RATE_CARD_KEY, serializeActiveCard, type ActiveCard } from "./rateApply";
import type { LocalApi, StateApi } from "./settings";

export interface RemovableState extends StateApi { remove(key: string): Promise<void> }
export type CardWhere = "app state" | "browser storage" | "none";

export interface RateCardStore {
  load(): Promise<{ active: ActiveCard | null; where: CardWhere }>;
  save(a: ActiveCard): Promise<CardWhere>;
  remove(): Promise<CardWhere>;
}

/** deleteAppState throws NotFound when nothing is stored: that is already the wanted end state. */
export async function deleteAppStateKey(fn: () => Promise<unknown>): Promise<void> {
  try { await fn(); } catch (e) { if (/not.?found|404/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e))) return; throw e; }
}

export function makeRateCardStore(state: RemovableState | null, local: (LocalApi & { removeItem?: (k: string) => void }) | null): RateCardStore {
  return {
    async load() {
      if (state) {
        try {
          const v = await state.get(RATE_CARD_KEY);
          if (v !== null) return { active: parseActiveCard(v), where: "app state" };
          return { active: null, where: "none" };
        } catch { /* fall through to browser storage */ }
      }
      try { const v = local?.getItem(RATE_CARD_KEY) ?? null; if (v !== null) return { active: parseActiveCard(v), where: "browser storage" }; } catch { /* blocked */ }
      return { active: null, where: "none" };
    },
    async save(a) {
      const text = serializeActiveCard(a);
      if (state) { try { await state.set(RATE_CARD_KEY, text); return "app state"; } catch { /* fall back */ } }
      if (!local) throw new Error("Nowhere to save the rate card (no app state, no browser storage).");
      local.setItem(RATE_CARD_KEY, text);
      return "browser storage";
    },
    async remove() {
      let where: CardWhere = "none";
      if (state) { await state.remove(RATE_CARD_KEY); where = "app state"; }
      try { local?.removeItem?.(RATE_CARD_KEY); } catch { /* blocked */ }
      return where;
    },
  };
}
