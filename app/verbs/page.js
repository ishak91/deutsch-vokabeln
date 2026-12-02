"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import TypedDrill from "@/components/TypedDrill";
import { useStore } from "@/components/Store";
import { check, checkPerf } from "@/lib/check";
import { unlockedForms, VERB_UNLOCK } from "@/lib/grammar";

const F = {
  pres: { key: "pres", label: "Present: what he/she does now (er …)", answer: (w) => "er " + w.pres, say: (w) => "er " + w.pres.split("/")[0], check: (v, w) => check(v, w.pres) },
  perf: { key: "perf", label: "Perfekt: what he/she did (er hat/ist …)", answer: (w) => "er " + w.perf, check: (v, w) => checkPerf(v, w.perf), say: (w) => "er " + w.perf.replace(/^(hat|ist)\/(hat|ist)/, "$1") },
  prat: { key: "prat", label: "Präteritum: the written past (er …)", answer: (w) => "er " + w.prat, say: (w) => "er " + w.prat.split("/")[0], check: (v, w) => check(v, w.prat) },
};
// Each mode lists the forms it asks; a mode is open once all its forms are unlocked by finished grammar steps
const MODES = [
  { id: "pres", label: "Present", forms: ["pres"] },
  { id: "perf", label: "Perfekt", forms: ["perf"] },
  { id: "presperf", label: "Present + Perfekt", forms: ["pres", "perf"] },
  { id: "prat", label: "Präteritum", forms: ["prat"] },
  { id: "all", label: "All three", forms: ["pres", "perf", "prat"] },
];
const STEP_OF = { pres: VERB_UNLOCK.pres, perf: VERB_UNLOCK.perf, prat: VERB_UNLOCK.prat };

// Verb forms. The page only asks forms from grammar steps the learner has finished (present after step 6,
// Perfekt after step 13, Präteritum after step 28), so it never tests something that hasn't been taught yet.
export default function Verbs() {
  const { state } = useStore();
  const [lessons, setLessons] = useState(null), [anyway, setAnyway] = useState(false), [mode, setMode] = useState(null);
  useEffect(() => { fetch("/api/grammar?index=1").then(r => r.json()).then(b => setLessons(b.lessons || [])).catch(() => setLessons([])); }, []);
  if (!lessons) return <div className="loading">Loading…</div>;
  const open = anyway ? { pres: true, perf: true, prat: true } : unlockedForms(lessons, state.gram || {});
  const avail = MODES.filter(m => m.forms.every(f => open[f]));
  const lockNote = (m) => { const f = m.forms.find(x => !open[x]); return f ? ` (after grammar step ${STEP_OF[f]})` : ""; };
  const cur = avail.find(m => m.id === mode) || avail.at(-1);

  if (!cur) return (
    <div className="panel">
      <h2 style={{ marginTop: 0 }}>Verb forms</h2>
      <p>Verb forms unlock as you finish grammar steps, so this page only asks what you have already learned.</p>
      <ul className="small">
        <li>Present (er fährt, er isst) after <b>step {VERB_UNLOCK.pres}</b>: verbs that change their vowel</li>
        <li>Perfekt (er hat gemacht, er ist gegangen) after <b>step {VERB_UNLOCK.perf}</b></li>
        <li>Präteritum (er ging, er kam) after <b>step {VERB_UNLOCK.prat}</b>, at B1</li>
      </ul>
      <div className="row">
        <Link className="btn primary" href="/grammar">Go to Grammar</Link>
        <button type="button" className="btn ghost" onClick={() => setAnyway(true)}>Practise all forms anyway</button>
      </div>
    </div>
  );
  return (
    <TypedDrill title="Verb forms" kind="v" filter={(w) => w.t === "v"} fields={cur.forms.map(f => F[f])}
      intro={"Type the er/sie/es form. " + (cur.forms.includes("perf") ? "For the Perfekt include the helper verb, e.g. hat gemacht, ist gegangen. " : "") + "The full table shows after you check."}
      extraControls={
        <select value={cur.id} onChange={(e) => setMode(e.target.value)} aria-label="Which forms">
          {MODES.map(m => <option key={m.id} value={m.id} disabled={!avail.includes(m)}>{m.label}{lockNote(m)}</option>)}
        </select>
      } />
  );
}
