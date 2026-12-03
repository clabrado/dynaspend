import React from "react";
import { createRoot } from "react-dom/client";
import { Intro } from "../../ui/app/intro/Intro";
import { Synth } from "../../ui/app/sound/synth";
// Harness: the intro alone. Shots must pass the REAL period total via ?total= and ?period= (from qa/fixtures/captured/intro.json).
// There is no fallback number — a missing total stays null ("Measuring spend…") so screenshots never invent spend.
const q = new URLSearchParams(location.search);
const raw = q.get("total");
const total = raw === "none" || raw == null || raw === "" ? null : Number(raw);
const periodLabel = q.get("period") || "1 week";
const currency = q.get("currency") || "USD";
const synth = new Synth();
(window as any).__done = false;
const App = () => {
  const [muted, setM] = React.useState(false);
  const [open, setOpen] = React.useState(true);
  return <div style={{ background: "#0C1622", minHeight: "100vh", color: "#fff" }}>
    {open ? <Intro total={total} currency={currency} periodLabel={periodLabel} error={null} synth={synth} muted={muted} onMute={(m) => { synth.setMuted(m); setM(m); }} onDone={() => { (window as any).__done = true; setOpen(false); }} /> : <h2 id="app">app</h2>}
  </div>;
};
createRoot(document.getElementById("root")!).render(<App />);
