// Mute setting, persisted in browser storage. Default is sound ON (the intro starts on a user click, so audio may play).
export const MUTE_KEY = "dynaspend.mute.v1";

export function getMuted(storage: Pick<Storage, "getItem"> | null = safeStorage()): boolean {
  try { return storage?.getItem(MUTE_KEY) === "1"; } catch { return false; }
}
export function setMuted(muted: boolean, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try { storage?.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* storage blocked: the setting lasts for this page only */ }
}
function safeStorage(): Storage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
