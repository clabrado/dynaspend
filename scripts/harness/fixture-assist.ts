// Harness stand-in for ui/app/data/assist.ts: a canned Assist so screenshots need no tenant. It answers like the real parser would
// after a model reply: one confident suggestion, one "no match". The real SDK call is not exercised here.
import { buildAssistPrompt, parseAssistResponse } from "../../ui/app/data/rateMatch";
import type { RateLine } from "../../ui/app/data/rateCard";
import type { AssistOutcome } from "../../ui/app/data/assist";

export const askAssist = (): Promise<string> => Promise.reject(new Error("not used in the harness"));
export async function suggestMappings(lines: readonly RateLine[], candidates: readonly string[]): Promise<AssistOutcome> {
  void buildAssistPrompt(lines, candidates);
  const reply = JSON.stringify({ mappings: lines.map((l) => /retention incl/i.test(l.capability)
    ? { rate_capability: l.capability, billing_capability: "Log Management & Analytics - Retain with Included Queries", confidence: 0.86, rationale: "Same retention tier; included queries and gibibyte-days match." }
    : { rate_capability: l.capability, billing_capability: null, confidence: 0.2, rationale: "No billing capability with this meaning." }) });
  await new Promise((r) => setTimeout(r, 150));
  return { status: "ok", result: parseAssistResponse(reply, candidates, lines.map((l) => l.capability)) };
}
