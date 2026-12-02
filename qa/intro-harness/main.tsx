import React from "react";
import { createRoot } from "react-dom/client";
import { Intro } from "../../ui/app/intro/Intro";
import { Synth } from "../../ui/app/sound/synth";
// Harness: the intro alone on a dark page. ?total=none holds the spend back, ?mute=1 starts muted.
const q = new URLSearchParams(location.search);
const total = q.get("total") === "none" ? null : Number(q.get("total") ?? 48213.77);
const synth = new Synth();
(window as any).__done = false;
const App = () => {
  const [muted, setM] = React.useState(false);
  const [open, setOpen] = React.useState(true);
  return <div style={{ background: "#0C1622", minHeight: "100vh", color: "#fff" }}>
    {open ? <Intro total={total} currency="USD" periodLabel="30 days" error={null} synth={synth} muted={muted} onMute={(m) => { synth.setMuted(m); setM(m); }} onDone={() => { (window as any).__done = true; setOpen(false); }} /> : <h2 id="app">app</h2>}
  </div>;
};
createRoot(document.getElementById("root")!).render(<App />);
