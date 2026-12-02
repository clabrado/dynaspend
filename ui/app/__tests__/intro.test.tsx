// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BEATS, END_MS, FIRST_GATED, FLASH_BEATS, initialIntro, introReducer, MIN_FLASH_GAP_MS, scramble } from "../intro/machine";
import { Intro, odometerCells } from "../intro/Intro";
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
  it("is 4 to 6 seconds long with ordered beats, and flashes stay under 3 per second", () => {
    expect(END_MS).toBeGreaterThanOrEqual(4000); expect(END_MS).toBeLessThanOrEqual(6000);
    const ats = BEATS.map((b) => b.at);
    expect([...ats].sort((a, b) => a - b)).toEqual(ats);
    expect(BEATS[FIRST_GATED].name).toBe("number");
    const f = BEATS.filter((b) => FLASH_BEATS.includes(b.name)).map((b) => b.at);
    for (let i = 1; i < f.length; i++) expect(f[i] - f[i - 1]).toBeGreaterThanOrEqual(MIN_FLASH_GAP_MS);
    for (let i = 0; i + 3 < f.length; i++) expect(f[i + 3] - f[i]).toBeGreaterThan(1000); // never 4 flashes inside one second
  });
  it("splits an amount into digits and fixed marks, and scrambles left to right", () => {
    expect(odometerCells("$1,2").map((c) => c.wheel)).toEqual([false, true, false, true]);
    expect(scramble("$1,234", 1, () => 0.9)).toBe("$1,234");
    expect(scramble("$1,234", 0, () => 0.9)).toBe("$9,999");
    expect(scramble("$1,234", 0.5, () => 0.9)).toBe("$1,299"); // 4 digits, first 2 kept
  });
});

describe("Intro component", () => {
  const mkSynth = () => { const s = new Synth(null); for (const m of ["thump", "coins", "chaChing", "rise", "bass"] as const) vi.spyOn(s, m); return s; };
  const props = (o: Partial<React.ComponentProps<typeof Intro>> = {}) => ({ total: 1234.5, currency: "USD", periodLabel: "1 week", error: null, synth: mkSynth(), muted: false, onMute: vi.fn(), onDone: vi.fn(), ...o });
  it("shows the DynaSpend wordmark on the start screen", () => {
    render(<Intro {...props()} />);
    expect(screen.getByTestId("intro-start").textContent).toContain("DynaSpend");
    expect(screen.getByTestId("wordmark").getAttribute("aria-label")).toBe("DynaSpend");
  });
  it("plays no sound before the gesture", () => {
    const p = props(); render(<Intro {...p} />);
    expect(p.synth.thump).not.toHaveBeenCalled();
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
  it("plays the cuts with their sounds, shows the real spend, then finishes", () => {
    vi.useFakeTimers();
    const p = props(); render(<Intro {...p} />);
    fireEvent.click(screen.getByTestId("intro-go"));
    act(() => { vi.advanceTimersByTime(10); });
    expect(screen.getByTestId("intro").getAttribute("data-beat")).toBe("dollar");
    expect(p.synth.thump).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(BEATS[1].at); });
    expect(p.synth.coins).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(BEATS[FIRST_GATED].at - BEATS[1].at); });
    expect(screen.getByTestId("intro").getAttribute("data-beat")).toBe("number");
    expect(screen.getByTestId("slam").getAttribute("aria-label")).toBe("$1,235");
    expect(p.synth.chaChing).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(700); });
    expect(screen.getByTestId("slam").textContent).toBe("$1,235");
    act(() => { vi.advanceTimersByTime(BEATS[3].at - BEATS[FIRST_GATED].at); });
    expect(screen.getByTestId("intro").getAttribute("data-beat")).toBe("wordmark");
    expect(p.synth.rise).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(BEATS[4].at - BEATS[3].at); });
    expect(p.synth.bass).toHaveBeenCalledTimes(1);
    expect(p.onDone).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(END_MS - BEATS[4].at + 20); });
    expect(p.onDone).toHaveBeenCalledTimes(1);
  });
  it("holds the number until the real spend arrives, then plays on", () => {
    vi.useFakeTimers();
    const p = props({ total: null }); const { rerender } = render(<Intro {...p} />);
    fireEvent.click(screen.getByTestId("intro-go"));
    act(() => { vi.advanceTimersByTime(END_MS + 2000); });
    expect(p.onDone).not.toHaveBeenCalled();
    expect(p.synth.chaChing).not.toHaveBeenCalled();
    rerender(<Intro {...p} total={50} />);
    act(() => { vi.advanceTimersByTime(50); });
    expect(p.synth.chaChing).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("slam").getAttribute("aria-label")).toBe("$50.00");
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
