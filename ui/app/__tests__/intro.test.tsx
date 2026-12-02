// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BEATS, COUNT_MS, easeOut, END_MS, FIRST_GATED, initialIntro, introReducer } from "../intro/machine";
import { Intro } from "../intro/Intro";
import { Synth } from "../sound/synth";

afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

describe("intro machine", () => {
  it("runs start, play, done", () => {
    let s = initialIntro({ reducedMotion: false, disabled: false });
    expect(s.stage).toBe("start");
    s = introReducer(s, "START"); expect(s.stage).toBe("play");
    s = introReducer(s, "FINISHED"); expect(s).toEqual({ stage: "done", reason: "finished" });
  });
  it("skip works from every stage and done is final", () => {
    for (const events of [[], ["START"]] as const) {
      let s = initialIntro({ reducedMotion: false, disabled: false });
      for (const e of events) s = introReducer(s, e);
      expect(introReducer(s, "SKIP")).toEqual({ stage: "done", reason: "skipped" });
    }
    expect(introReducer({ stage: "done", reason: "finished" }, "START").stage).toBe("done");
  });
  it("reduced motion and the disabled flag go straight in", () => {
    expect(initialIntro({ reducedMotion: true, disabled: false })).toEqual({ stage: "done", reason: "reduced-motion" });
    expect(initialIntro({ reducedMotion: false, disabled: true })).toEqual({ stage: "done", reason: "disabled" });
  });
  it("ignores events from the wrong stage", () => {
    const s = initialIntro({ reducedMotion: false, disabled: false });
    expect(introReducer(s, "FINISHED")).toBe(s);
  });
  it("is 3 to 4 seconds long with ordered beats and no flash beats", () => {
    expect(END_MS).toBeGreaterThanOrEqual(3000); expect(END_MS).toBeLessThanOrEqual(4000);
    const ats = BEATS.map((b) => b.at);
    expect([...ats].sort((a, b) => a - b)).toEqual(ats);
    expect(BEATS[FIRST_GATED].name).toBe("count");
    expect(COUNT_MS).toBe(BEATS[2].at - BEATS[1].at);
    expect(BEATS.map((b) => b.name)).toEqual(["meter", "count", "land", "mark", "exit"]);
  });
  it("eases the count smoothly from 0 to 1 and never overshoots", () => {
    expect(easeOut(0)).toBe(0); expect(easeOut(1)).toBe(1); expect(easeOut(2)).toBe(1); expect(easeOut(-1)).toBe(0);
    let last = 0;
    for (let i = 1; i <= 20; i++) { const v = easeOut(i / 20); expect(v).toBeGreaterThan(last); last = v; }
  });
});

describe("Intro component", () => {
  const mkSynth = () => { const s = new Synth(null); for (const m of ["swell", "chime", "soft"] as const) vi.spyOn(s, m); return s; };
  const props = (o: Partial<React.ComponentProps<typeof Intro>> = {}) => ({ total: 1234.5, currency: "USD", periodLabel: "1 week", error: null, synth: mkSynth(), muted: false, onMute: vi.fn(), onDone: vi.fn(), ...o });
  it("shows the DynaSpend wordmark and the Open DynaSpend button on the start screen", () => {
    render(<Intro {...props()} />);
    expect(screen.getByTestId("intro-start").textContent).toContain("DynaSpend");
    expect(screen.getByTestId("wordmark").getAttribute("aria-label")).toBe("DynaSpend");
    expect(screen.getByTestId("intro-go").textContent).toBe("Open DynaSpend");
    expect(document.body.textContent).not.toMatch(/cash in/i);
  });
  it("plays no sound before the gesture", () => {
    const p = props(); render(<Intro {...p} />);
    expect(p.synth.swell).not.toHaveBeenCalled();
  });
  it("Skip button, Escape and Enter leave the intro", () => {
    const a = props(); render(<Intro {...a} />);
    fireEvent.click(screen.getByTestId("intro-skip"));
    expect(a.onDone).toHaveBeenCalledTimes(1);
    cleanup();
    const b = props(); render(<Intro {...b} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(b.onDone).toHaveBeenCalledTimes(1);
    cleanup();
    const c = props(); render(<Intro {...c} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(c.onDone).not.toHaveBeenCalled(); // on the start screen Enter presses the focused start button
    fireEvent.click(screen.getByTestId("intro-go"));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(c.onDone).toHaveBeenCalledTimes(1);
  });
  it("the mute button reports the toggle", () => {
    const p = props(); render(<Intro {...p} />);
    fireEvent.click(screen.getByTestId("intro-mute"));
    expect(p.onMute).toHaveBeenCalledWith(true);
  });
  it("counts the real spend up, chimes when it lands, shows both marks, then finishes", () => {
    vi.useFakeTimers();
    const p = props(); render(<Intro {...p} />);
    fireEvent.click(screen.getByTestId("intro-go"));
    act(() => { vi.advanceTimersByTime(10); });
    expect(screen.getByTestId("intro").getAttribute("data-beat")).toBe("meter");
    expect(p.synth.swell).toHaveBeenCalledTimes(1);
    expect(p.synth.chime).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(BEATS[1].at + 5); });
    act(() => { vi.advanceTimersByTime(COUNT_MS / 2); }); // the count starts when the beat renders
    expect(screen.getByTestId("intro").getAttribute("data-beat")).toBe("count");
    const mid = screen.getByTestId("spend-figure").textContent ?? "";
    expect(mid).toMatch(/^\$[\d,]+$/); // a real, partial amount, not a decoy
    expect(Number(mid.replace(/[^\d]/g, ""))).toBeGreaterThan(0);
    expect(Number(mid.replace(/[^\d]/g, ""))).toBeLessThan(1235);
    expect(screen.getByTestId("spend-figure").getAttribute("aria-label")).toBe("$1,235");
    act(() => { vi.advanceTimersByTime(COUNT_MS / 2); });
    expect(screen.getByTestId("intro").getAttribute("data-beat")).toBe("land");
    expect(screen.getByTestId("spend-figure").textContent).toBe("$1,235");
    expect(p.synth.chime).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(BEATS[3].at - BEATS[2].at + 20); });
    expect(screen.getByTestId("intro").getAttribute("data-beat")).toBe("mark");
    expect(screen.getAllByTestId("wordmark")).toHaveLength(1);
    expect(p.synth.soft).toHaveBeenCalledTimes(1);
    expect(p.onDone).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(END_MS - BEATS[3].at + 100); });
    expect(p.onDone).toHaveBeenCalledTimes(1);
  });
  it("holds on the meter until the real spend arrives, then plays on", () => {
    vi.useFakeTimers();
    const p = props({ total: null }); const { rerender } = render(<Intro {...p} />);
    fireEvent.click(screen.getByTestId("intro-go"));
    act(() => { vi.advanceTimersByTime(END_MS + 2000); });
    expect(p.onDone).not.toHaveBeenCalled();
    expect(p.synth.chime).not.toHaveBeenCalled();
    expect(screen.getByTestId("spend-figure").textContent).toBe("");
    rerender(<Intro {...p} total={50} />);
    act(() => { vi.advanceTimersByTime(BEATS[2].at + 100); });
    expect(p.synth.chime).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("spend-figure").textContent).toBe("$50.00");
    act(() => { vi.advanceTimersByTime(END_MS + 100); });
    expect(p.onDone).toHaveBeenCalledTimes(1);
  });
  it("does not trap the user when the spend cannot be measured", () => {
    const p = props({ total: null, error: "Missing permission" }); render(<Intro {...p} />);
    expect(screen.getByTestId("intro-start").textContent).toContain("Missing permission");
    fireEvent.click(screen.getByTestId("intro-go"));
    expect(p.onDone).toHaveBeenCalledTimes(1);
  });
  it("renders nothing when disabled", () => {
    const p = props({ disabled: true }); render(<Intro {...p} />);
    expect(screen.queryByTestId("intro")).toBeNull();
    expect(p.onDone).toHaveBeenCalledTimes(1);
  });
  it("goes straight in under prefers-reduced-motion", () => {
    const mm = vi.fn().mockReturnValue({ matches: true }); vi.stubGlobal("matchMedia", mm); (window as unknown as { matchMedia?: unknown }).matchMedia = mm;
    const p = props(); render(<Intro {...p} />);
    expect(screen.queryByTestId("intro")).toBeNull();
    expect(p.onDone).toHaveBeenCalledTimes(1);
    delete (window as unknown as { matchMedia?: unknown }).matchMedia; vi.unstubAllGlobals();
  });
});
