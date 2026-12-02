// Grail runner: execute one DQL string, cache by the string, limit concurrency. The AppEngine SDK authenticates with
// the app's own scopes (app.config.json); there are no tokens in code.
import { queryExecutionClient } from "@dynatrace-sdk/client-query";
import type { Row } from "./model";

const cache = new Map<string, Promise<Row[]>>();
const MAX_PARALLEL = 4;
let running = 0;
const waiting: (() => void)[] = [];

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((res) => waiting.push(res));
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

/** Execute one DQL string and poll until it finishes. */
export async function executeDql(dql: string): Promise<Row[]> {
  const start = await queryExecutionClient.queryExecute({
    body: { query: dql, requestTimeoutMilliseconds: 60000, maxResultRecords: 50000, defaultScanLimitGbytes: 500, fetchTimeoutSeconds: 120 },
  });
  if (start.result) return (start.result.records ?? []) as Row[];
  const token = start.requestToken;
  for (let i = 0; token && i < 120; i++) {
    const p = await queryExecutionClient.queryPoll({ requestToken: token, requestTimeoutMilliseconds: 2000 });
    if (p.state === "SUCCEEDED") return (p.result?.records ?? []) as Row[];
    if (p.state === "FAILED" || p.state === "CANCELLED") throw new Error(`Query ${p.state.toLowerCase()}`);
  }
  throw new Error("Query timed out");
}

/** Run a query once per distinct DQL string. A failed query leaves the cache so the next call retries. */
export function runDql(dql: string): Promise<Row[]> {
  let p = cache.get(dql);
  if (!p) {
    p = slot(() => executeDql(dql));
    p.catch(() => cache.delete(dql));
    cache.set(dql, p);
  }
  return p;
}

export const clearQueryCache = (): void => cache.clear();
