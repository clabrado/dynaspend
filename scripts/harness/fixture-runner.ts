// Harness stand-in for ui/app/data/runner.ts: answers each DQL string from the REAL results captured with `npm run capture-fixtures`.
// A DQL string that was not captured is a console error and an empty result, so a miss can never produce a tidy-looking page.
import fixture from "../../qa/fixtures/captured/fixture.json";
import type { Row } from "../../ui/app/data/model";

const results = (fixture as { results: Record<string, Row[]> }).results;
const on = (): boolean => typeof location !== "undefined" && new URLSearchParams(location.search).get("fixture") === "1";

export function runDql(dql: string): Promise<Row[]> {
  if (!on()) return Promise.reject(new Error("fixture mode needs ?fixture=1"));
  const hit = results[dql];
  if (!hit) { console.error(`FIXTURE MISS: ${dql.slice(0, 240).replace(/\n/g, " ")}`); return Promise.resolve([]); }
  return Promise.resolve(hit);
}
export const executeDql = runDql;
export const clearQueryCache = (): void => undefined;
