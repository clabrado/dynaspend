// App function used by the dynaspend-rate-card skill (dtctl exec function my.dynaspend/rate-card). The Dynatrace state API needs the
// Dt-App-Context header, which dtctl and the ad-hoc JavaScript runtime cannot send; an app function runs inside the app, so it can.
// It reads and writes the SAME cross-user app state key the app reads (dynaspend.ratecard.v1). The stored value is validated first.
import { stateClient } from "@dynatrace-sdk/client-state";
import { parseActiveCard, RATE_CARD_KEY } from "../ui/app/data/rateApply";

type Payload = { action?: "get" | "set" | "remove"; value?: string };

const isNotFound = (e: unknown): boolean => /not.?found|404/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));

export default async function (payload: Payload = {}) {
  const action = payload.action ?? "get";
  if (action === "get") {
    try { return { ok: true, value: (await stateClient.getAppState({ key: RATE_CARD_KEY })).value }; } catch (e) { if (isNotFound(e)) return { ok: true, value: null }; throw e; }
  }
  if (action === "set") {
    if (typeof payload.value !== "string" || !parseActiveCard(payload.value)) return { ok: false, error: "value is not a valid stored rate card (version 1, valid card, mapping array)" };
    await stateClient.setAppState({ key: RATE_CARD_KEY, body: { value: payload.value } });
    return { ok: true };
  }
  if (action === "remove") {
    try { await stateClient.deleteAppState({ key: RATE_CARD_KEY }); } catch (e) { if (!isNotFound(e)) throw e; }
    return { ok: true };
  }
  return { ok: false, error: `unknown action ${String(action)}` };
}
