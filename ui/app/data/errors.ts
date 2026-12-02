// Which app scope each data source needs, and plain error text. The scope is named at the call site, never guessed from
// the error message, so a 403 on Smartscape says "storage:smartscape:read" and not "billing".
export type Need = "billing" | "smartscape" | "metrics" | "rules" | "state";

export const NEED_LABEL: Record<Need, string> = {
  billing: "billing usage events", smartscape: "Smartscape hosts and clusters", metrics: "included-volume metrics (dt.billing.*)",
  rules: "ingest enrichment rules", state: "saved settings",
};

export const NEED_SCOPES: Record<Need, readonly string[]> = {
  billing: ["storage:system:read", "storage:buckets:read"],
  smartscape: ["storage:smartscape:read"],
  metrics: ["storage:metrics:read"],
  rules: ["settings:objects:read"],
  state: ["state:app-states:read", "state:app-states:write"],
};

const PERMISSION_TEXT = /forbidden|permission|not allowed|unauthori[sz]ed|insufficient|access denied|\b40[13]\b/i;

/** True when an error from the SDK or Grail means "not allowed", not "failed". */
export function isPermissionError(e: unknown): boolean {
  if (e && typeof e === "object") {
    const o = e as { status?: unknown; code?: unknown; response?: { status?: unknown } };
    for (const v of [o.status, o.code, o.response?.status]) if (v === 401 || v === 403 || v === "401" || v === "403") return true;
  }
  return PERMISSION_TEXT.test(rawText(e));
}

function rawText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try { return JSON.stringify(e); } catch { return String(e); }
}

/** A failure that remembers which source it came from, so the UI can name the missing scope. */
export class SourceError extends Error {
  constructor(readonly need: Need, readonly permission: boolean, readonly detail: string) {
    super(permission ? `Missing permission for ${NEED_LABEL[need]}. This app needs the scope${NEED_SCOPES[need].length > 1 ? "s" : ""} ${NEED_SCOPES[need].join(" and ")}, and your user needs an IAM policy that allows it.` : `${NEED_LABEL[need]} could not be read: ${detail}`);
    this.name = "SourceError";
  }
}

/** Run a read and tag any failure with its source. */
export async function guard<T>(need: Need, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof SourceError) throw e;
    throw new SourceError(need, isPermissionError(e), rawText(e).slice(0, 200));
  }
}

/** Plain error text for the UI. */
export function errorText(e: unknown): string {
  if (e instanceof SourceError) return e.message;
  return rawText(e).slice(0, 240);
}
