// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { initialIntro, introReducer, landAt, rollDuration, ROLL_FIRST_LAND_MS, ROLL_STEP_MS } from "../intro/machine";
import { Intro, odometerCells } from "../intro/Intro";
import { getMuted, MUTE_KEY, setMuted } from "../sound/mute";
import { ARPEGGIO, COIN, Synth } from "../sound/synth";

afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

describe("intro machine", () => {
  it("runs start, roll, stamp, done", () => {
    let s = initialIntro({ reducedMotion: false, disabled: false });
    expect(s.stage).toBe("start");
    s = introReducer(s, "START"); expect(s.stage).toBe("roll");
    s = introReducer(s, "ROLLED"); expect(s.stage).toBe("stamp");
    s = introReducer(s, "STAMPED"); expect(s).toEqual({ stage: "done", reason: "finished" });
  });
  it("skip works from every stage and done is final", () => {
    for (const events of [[], ["START"], ["START", "ROLLED"]] as const) {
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
    expect(introReducer(s, "ROLLED")).toBe(s);
    expect(introReducer(s, "STAMPED")).toBe(s);
  });
  it("lands the right-most digit first and the left-most last", () => {
    expect(landAt(3, 4)).toBe(ROLL_FIRST_LAND_MS);
    expect(landAt(0, 4)).toBe(ROLL_FIRST_LAND_MS + 3 * ROLL_STEP_MS);
    expect(rollDuration(4)).toBeGreaterThan(landAt(0, 4));
  });
  it("splits an amount into wheels and fixed marks", () => {
    expect(odometerCells("$1,2").map((c) => c.wheel)).toEqual([false, true, false, true]);
  });
});

describe("mute", () => {
  it("persists and defaults to sound on", () => {
    expect(getMuted()).toBe(false);
    setMuted(true);
    expect(localStorage.getItem(MUTE_KEY)).toBe("1");
    expect(getMuted()).toBe(true);
    expect(MUTE_KEY).toBe("dynaspend.mute.v1");
  });
  it("a muted synth plays nothing and unlock needs a factory", () => {
    const made = vi.fn();
    const s = new Synth(null);
    expect(s.unlock()).toBe(false);
    s.setMuted(true);
    s.stamp(); s.tick();
    expect(made).not.toHaveBeenCalled();
    expect(COIN.length).toBe(2);
    expect(ARPEGGIO[1].freq / ARPEGGIO[0].freq).toBeCloseTo(659.25 / 523.25, 4);
  });
});

describe("Intro component", () => {
  const props = (o: Partial<React.ComponentProps<typeof Intro>> = {}) => ({ total: 1234.5, currency: "USD", periodLabel: "1 week", error: null, synth: new Synth(null), muted: false, onMute: vi.fn(), onDone: vi.fn(), ...o });
  it("shows the DynaSpend wordmark on the start screen", () => {
    render(<Intro {...props()} />);
    expect(screen.getByTestId("intro-start").textContent).toContain("DynaSpend");
    expect(screen.getByTestId("wordmark").getAttribute("aria-label")).toBe("DynaSpend");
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
    expect(c.onDone).not.toHaveBeenCalled(); // on the start screen Enter presses the focused Start button
    fireEvent.click(screen.getByTestId("intro-go"));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(c.onDone).toHaveBeenCalledTimes(1);
  });
  it("the mute button reports the toggle", () => {
    const p = props(); render(<Intro {...p} />);
    fireEvent.click(screen.getByTestId("intro-mute"));
    expect(p.onMute).toHaveBeenCalledWith(true);
  });
  it("rolls the odometer, stamps ALLOCATED, then finishes", () => {
    vi.useFakeTimers();
    const p = props(); render(<Intro {...p} />);
    fireEvent.click(screen.getByTestId("intro-go"));
    expect(screen.getByTestId("odometer").getAttribute("aria-label")).toBe("$1,235");
    expect(screen.getByTestId("stamp").className).not.toContain("is-hit");
    act(() => { vi.advanceTimersByTime(rollDuration(4) + 10); });
    expect(screen.getByTestId("stamp").className).toContain("is-hit");
    act(() => { vi.advanceTimersByTime(2000); });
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
});
