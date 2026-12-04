// Dynatrace Assist (Davis CoPilot) for the lines the deterministic matcher could not place. Official SDK: @dynatrace-sdk/client-davis-copilot,
// copilotClient.recommenderConversation (scope davis-copilot:conversations:execute). Only capability names and units are sent, never prices.
import { copilotClient } from "@dynatrace-sdk/client-davis-copilot";
import type { RateLine } from "./rateCard";
import { buildAssistPrompt, parseAssistResponse, type AssistParse } from "./rateMatch";

export type AssistOutcome = { status: "ok"; result: AssistParse } | { status: "unavailable"; reason: string };
export type AskFn = (prompt: string) => Promise<string>;

/** The real call. Instruction context asks for JSON; document retrieval is off so the reply is not padded with doc excerpts. */
export const askAssist: AskFn = async (prompt) => {
  const res = await copilotClient.recommenderConversation({
    body: {
      text: prompt,
      context: [
        { type: "document-retrieval", value: "disabled" },
        { type: "instruction", value: "Answer with one strict JSON object and nothing else." },
      ],
      annotations: { origin_application_context: "my.dynaspend" },
    },
  });
  if (Array.isArray(res)) {
    // Streaming shape: join the content events.
    return res.map((e) => (e.event === "content" && e.data && typeof (e.data as { text?: unknown }).text === "string" ? (e.data as { text: string }).text : "")).join("");
  }
  if (res.status === "FAILED") throw new Error("Assist reported FAILED");
  return res.text;
};

/** Reason shown to the user. Never throws. */
export function unavailableReason(e: unknown): string {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/403|forbidden|permission|scope/i.test(m)) return "Assist is not permitted for this app (scope davis-copilot:conversations:execute is missing or not granted)";
  if (/404|not.?found/i.test(m)) return "Assist is not available on this tenant";
  if (/network|fetch|timeout|abort/i.test(m)) return "Assist could not be reached";
  return "Assist did not answer";
}

export async function suggestMappings(lines: readonly RateLine[], candidates: readonly string[], ask: AskFn = askAssist): Promise<AssistOutcome> {
  if (lines.length === 0) return { status: "ok", result: { mappings: [], rejected: [] } };
  try {
    const text = await ask(buildAssistPrompt(lines, candidates));
    const result = parseAssistResponse(text, candidates, lines.map((l) => l.capability));
    if (result.error) return { status: "unavailable", reason: `Assist replied, but not in a usable form (${result.error})` };
    return { status: "ok", result };
  } catch (e) {
    return { status: "unavailable", reason: unavailableReason(e) };
  }
}
