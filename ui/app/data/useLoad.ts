import { useEffect, useRef, useState } from "react";
import { errorText } from "./errors";

export type Load<T> = { status: "idle" | "loading" } | { status: "ready"; data: T } | { status: "error"; error: string };

/** Run an async loader whenever `key` changes. Results of an older key are dropped. A null key keeps the loader idle. */
export function useLoad<T>(key: string | null, fn: () => Promise<T>): Load<T> {
  const [state, setState] = useState<{ key: string | null; load: Load<T> }>({ key: null, load: { status: "idle" } });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (key === null) return;
    let live = true;
    fnRef.current().then(
      (data) => { if (live) setState({ key, load: { status: "ready", data } }); },
      (e: unknown) => { if (live) setState({ key, load: { status: "error", error: errorText(e) } }); },
    );
    return () => { live = false; };
  }, [key]);
  if (key === null) return { status: "idle" };
  return state.key === key ? state.load : { status: "loading" };
}
