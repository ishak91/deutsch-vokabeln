"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { useStore } from "@/components/Store";
import { SpeakButton } from "@/components/Audio";
import { UmlautBar } from "@/components/Word";
import { useKeys } from "@/components/useKeys";
import AskAI, { useAiReady } from "@/components/AskAI";
import SayIt from "@/components/SayIt";
import { STAGES, SCREENS, PASS, ready, markedWords, plain, checkExercise, answersOf, tilesOf, pickReview, dueCount, shuffle } from "@/lib/grammar";

// Grammar: the 40-step path from A1 to B1. Every lesson runs the same loop:
// see examples, notice the pattern, read the rule, practise (8 of 10 to pass), then use it in your own sentences.
export default function Grammar() {
  const { state } = useStore();
  const [lessons, setLessons] = useState(null), [err, setErr] = useState("");
  const [open, setOpen] = useState(null);       // lesson id
  const [review, setReview] = useState(null);   // exercises of a review round

  useEffect(() => {
    fetch("/api/grammar").then(r => r.json()).then(b => { if (b.error) throw new Error(b.error); setLessons(b.lessons); })
      .catch(e => setErr("Couldn't load the grammar lessons: " + e.message));
    const s = new URLSearchParams(window.location.search).get("s");
    if (s) setOpen(s);
  }, []);
  // the open lesson goes into the address, so a link (or a reload) opens it again
  const go = (id) => {
    setOpen(id); setReview(null);
    window.history.replaceState(null, "", id ? `/grammar?s=${id}` : "/grammar");
    window.scrollTo(0, 0);
  };

  if (err) return <div className="alert">{err}</div>;
  if (!lessons) return <div className="loading">Loading lessons…</div>;
  const prog = state.gram || {};
  const lesson = open && lessons.find(l => l.id === open);
  if (lesson) {
    const after = lessons.find(l => l.step > lesson.step && ready(l));
    return <Lesson key={lesson.id} l={lesson} prog={prog[lesson.id]} onBack={() => go(null)} onNext={after ? () => go(after.id) : null} />;
  }
  if (review) return (
    <div className="panel">
      <div className="row between"><h2 style={{ margin: 0 }}>Review</h2><button type="button" className="btn ghost" onClick={() => setReview(null)}>← All steps</button></div>
      <p className="small muted">A mix of exercises from steps you have finished.</p>
      <Practice items={review} mode="review" byId={Object.fromEntries(lessons.map(l => [l.id, l]))}
        actions={<button type="button" className="btn primary" onClick={() => setReview(null)}>Back to the steps</button>} />
    </div>
  );
  return <Path lessons={lessons} prog={prog} onOpen={go} onReview={() => setReview(pickReview(lessons, prog))} />;
}

/* ---------- the path of steps ---------- */
function Path({ lessons, prog, onOpen, onReview }) {
  const done = lessons.filter(l => prog[l.id]?.done).length;
  const next = lessons.find(l => ready(l) && !prog[l.id]?.done);
  const due = dueCount(lessons, prog);
  const stages = [...new Set(lessons.map(l => l.stage))];
  return (
    <>
      <div className="panel hero">
        <div className="eyebrow">Grammar · A1 to B1</div>
        <h1>{done} of {lessons.length} steps done</h1>
        <p className="muted">Small steps in a fixed order, each one building on the last. Every step: see examples, notice the pattern, read a short rule, practise, then use it in your own sentences.</p>
        <div className="bar"><i style={{ width: (done / lessons.length) * 100 + "%", background: "var(--good)" }} /></div>
        <div className="row" style={{ marginTop: 18 }}>
          {next && <button type="button" className="btn primary" onClick={() => onOpen(next.id)}>{done ? "Next" : "Start"}: step {next.step} · {next.title}</button>}
          {done > 0 && <button type="button" className="btn" onClick={onReview}>Review{due ? ` · ${due} step${due === 1 ? "" : "s"} due` : ""}</button>}
        </div>
      </div>
      {stages.map(s => (
        <section key={s} className="panel gstage">
          <div className="row between">
            <h2 style={{ margin: 0 }}>Stage {s} · {STAGES[s]?.title}</h2>
            <span className={"lvtag lv" + ({ A1: "E", A2: "M", B1: "H" }[STAGES[s]?.level] || "E")}>{STAGES[s]?.level}</span>
          </div>
          <div className="gsteps">
            {lessons.filter(l => l.stage === s).map(l => {
              const p = prog[l.id], ok = ready(l);
              return (
                <button key={l.id} type="button" className={"gstep" + (p?.done ? " done" : "") + (next?.id === l.id ? " next" : "")} disabled={!ok} onClick={() => onOpen(l.id)}>
                  <span className="gnum">{p?.done ? "✓" : l.step}</span>
                  <span className="gtext"><b>{l.title}</b><small>{ok ? l.goal : "Coming soon"}</small></span>
                  {p?.best > 0 && <span className="small muted">{p.best}%</span>}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}

/* ---------- one lesson: five screens ---------- */
function Lesson({ l, prog, onBack, onNext }) {
  const [screen, setScreen] = useState(0);
  const [found, setFound] = useState(false);    // Notice: pattern found or shown
  const show = (i) => { setScreen(i); window.scrollTo(0, 0); };
  const stage = STAGES[l.stage];
  return (
    <div className="panel glesson">
      <div className="row between">
        <button type="button" className="btn ghost" onClick={onBack}>← All steps</button>
        <span className="small muted">Step {l.step} · {l.level} · {stage?.title}{prog?.done ? " · done ✓" : ""}</span>
      </div>
      <h2 style={{ marginBottom: 4 }}>{l.title}</h2>
      <p className="muted" style={{ marginTop: 0 }}>{l.goal}</p>
      <div className="gscreens" role="tablist">
        {SCREENS.map((s, i) => <button key={s} type="button" role="tab" aria-selected={screen === i} className={screen === i ? "on" : ""} onClick={() => show(i)}><span>{i + 1}</span>{s}</button>)}
      </div>

      {screen === 0 && (
        <div className="gbody">
          <p className="small muted">Read and listen. Don&apos;t look for a rule yet: just get a feel for the sentences.</p>
          <ul className="gsee">
            {l.see.map((s, i) => <li key={i}><span lang="de" className="gde">{plain(s.de)}</span><SpeakButton small text={plain(s.de)} /><span className="muted small">{s.en}</span></li>)}
          </ul>
        </div>
      )}
      {screen === 1 && <Notice l={l} found={found} setFound={setFound} />}
      {screen === 2 && (
        <div className="gbody">
          {l.rule.map((p, i) => <p key={i}>{rich(p)}</p>)}
          {l.table && (
            <div className="gtablewrap">
              <table className="gtable">
                {l.table.head.length > 0 && <thead><tr>{l.table.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>}
                <tbody>{l.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} lang={j ? "de" : undefined}>{rich(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
          {l.tip && <p className="gtip"><b>Watch out:</b> {rich(l.tip)}</p>}
        </div>
      )}
      {screen === 3 && (
        <Practice items={l.practice.map(ex => ({ ...ex, lesson: l.id }))} mode="check"
          actions={<button type="button" className="btn primary" onClick={() => show(4)}>Next: use it yourself →</button>} />
      )}
      {screen === 4 && <UseIt l={l} onBack={onBack} onNext={onNext} />}

      {screen < 3 && (
        <div className="row gnav">
          {screen > 0 && <button type="button" className="btn ghost" onClick={() => show(screen - 1)}>← Back</button>}
          <button type="button" className="btn primary" onClick={() => show(screen + 1)}>{screen === 2 ? "Practise →" : "Next →"}</button>
        </div>
      )}
    </div>
  );
}

// **bold** inside lesson text
function rich(s) {
  return String(s).split(/\*\*(.+?)\*\*/).map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p));
}

// Notice: the learner taps the word they think holds the pattern; then the marked parts light up in every sentence
function Notice({ l, found, setFound }) {
  const [msg, setMsg] = useState("");
  const tap = (word) => {
    if (found) return;
    if (word.some(p => p.mark)) { setFound(true); setMsg("Yes, that's it! Look at the coloured parts in every sentence."); }
    else setMsg("Not that one. Compare the sentences: what is different?");
  };
  return (
    <div className="gbody">
      <p><b>{l.notice}</b></p>
      <p className="small muted">{found ? "The pattern is marked in colour." : "Tap a word that shows the pattern."}</p>
      <ul className="gsee notice">
        {l.see.map((s, i) => (
          <li key={i}>
            <span lang="de" className="gde">
              {markedWords(s.de).map((w, j) => (
                <Fragment key={j}>{j > 0 && " "}<button type="button" className="gword" onClick={() => tap(w)}>
                  {w.map((p, k) => (found && p.mark ? <mark key={k} className="gmark">{p.text}</mark> : <span key={k}>{p.text}</span>))}
                </button></Fragment>
              ))}
            </span>
            <SpeakButton small text={plain(s.de)} />
          </li>
        ))}
      </ul>
      {msg && <div className={"fb small " + (found ? "ok" : "no")}>{msg}</div>}
      {!found && <button type="button" className="btn ghost" onClick={() => { setFound(true); setMsg(""); }}>Show me</button>}
    </div>
  );
}

/* ---------- practice: one exercise at a time ---------- */
// items: exercises (each with .lesson). A wrong answer comes back once at the end; only first tries count.
// mode "check" saves the lesson's result; "review" saves each lesson's share of the round.
function Practice({ items, mode, actions }) {
  const { grammarResult } = useStore();
  const [queue, setQueue] = useState(() => items.map((_, i) => i));
  const [first, setFirst] = useState({});       // index -> right on the first try
  const [input, setInput] = useState(""), [tiles, setTiles] = useState([]), [res, setRes] = useState(null);
  const [saved, setSaved] = useState(null);
  const inputRef = useRef(null);
  const i = queue[0], ex = items[i];
  const bank = useRef({}), retried = useRef(new Set());
  if (ex?.t === "order" && !bank.current[i]) bank.current[i] = shuffle(tilesOf(ex).map((w, k) => ({ w, k })));

  // Clear the answer in the same update that moves the queue: clearing it in an effect left one render where the
  // new exercise met the old answer (a typed string shown as word tiles crashed the page).
  const advance = (q) => { setInput(""); setTiles([]); setRes(null); setQueue(q); };
  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 0); }, [queue]);

  const check = (val) => {
    if (res) return;
    const v = val ?? (ex.t === "order" ? tiles.map(t => t.w) : input);
    if (ex.t !== "order" && !String(v).trim()) return;
    const r = checkExercise(ex, v);
    setRes({ ...r, picked: v });
    if (!(i in first)) setFirst(f => ({ ...f, [i]: r.ok }));
  };
  const next = () => {
    const back = !res.ok && !retried.current.has(i);
    if (back) retried.current.add(i);
    const q = [...queue.slice(1), ...(back ? [i] : [])];
    if (!q.length) finish();
    advance(q);
  };
  const finish = () => {
    const res1 = { ...first };
    const total = items.length, right = Object.values(res1).filter(Boolean).length;
    if (mode === "check") grammarResult(items[0].lesson, right, total, "check");
    else {
      const per = {};
      items.forEach((x, k) => { per[x.lesson] = per[x.lesson] || [0, 0]; per[x.lesson][1]++; if (res1[k]) per[x.lesson][0]++; });
      Object.entries(per).forEach(([id, [r, t]]) => grammarResult(id, r, t, "review"));
    }
    setSaved({ right, total });
  };
  // Enter on a focused button already clicks it ("Next →" has focus), so only handle Enter elsewhere, or it runs twice
  useKeys((e) => { if (res && e.key === "Enter" && e.target.tagName !== "BUTTON") next(); });

  if (!items.length) return <p className="muted">Nothing to review yet. Finish a step first.</p>;
  if (saved) {
    const pass = saved.right / saved.total >= PASS;
    return (
      <div className="gdone">
        <div className={"verdict " + (pass ? "right" : "almost")}>{saved.right} of {saved.total} right on the first try · +{saved.right * 2}</div>
        <p className="muted">{mode === "check"
          ? pass ? "Step done! It comes back in a short review tomorrow." : `You need ${Math.ceil(PASS * saved.total)} of ${saved.total} to finish the step. Read the rule again, then practise once more.`
          : pass ? "Well done. These steps come back later, with a longer gap." : "The missed steps come back tomorrow."}</p>
        <div className="row" style={{ justifyContent: "center" }}>
          {mode === "check" && <button type="button" className="btn" onClick={() => { setFirst({}); setSaved(null); bank.current = {}; retried.current = new Set(); advance(items.map((_, k) => k)); }}>Practise again</button>}
          {actions}
        </div>
      </div>
    );
  }
  const answer = answersOf(ex)[0];
  const full = ex.q && ex.q.includes("___") ? ex.q.replace("___", answer) : answer;
  const doneN = Object.keys(first).length;
  return (
    <div className="gex">
      <div className="small muted">{doneN + (res && !(i in first) ? 1 : 0)} / {items.length}{retried.current.has(i) && !res ? " · once more" : ""}</div>
      <div className="gq">{TASK[ex.t](ex)}</div>
      {ex.t === "pick" && (
        <>
          <div lang="de" className="gsent">{fill(ex.q, res?.picked, res && !res.ok)}</div>
          <div className="row gopts">
            {ex.o.map(o => <button key={o} type="button" lang="de" className={"btn" + (res ? o === ex.a ? " right" : o === res.picked ? " wrong" : "" : "")} disabled={!!res} onClick={() => check(o)}>{o}</button>)}
          </div>
        </>
      )}
      {ex.t === "gap" && (
        <form onSubmit={(e) => { e.preventDefault(); check(); }}>
          <div lang="de" className="gsent">
            {ex.q.split("___")[0]}
            <input ref={inputRef} className="ggap" type="text" value={input} readOnly={!!res} onChange={(e) => setInput(e.target.value)} aria-label="Missing word"
              autoComplete="off" autoCapitalize="off" spellCheck={false} size={Math.max(6, answer.length + 2)} />
            {ex.q.split("___")[1]}
          </div>
          {ex.h && <div className="small muted">({ex.h})</div>}
          {!res && <><UmlautBar inputRef={inputRef} onInsert={setInput} /><button className="btn primary" type="submit" disabled={!input.trim()}>Check</button></>}
        </form>
      )}
      {ex.t === "tr" && (
        <form onSubmit={(e) => { e.preventDefault(); check(); }}>
          <div lang="de" className="gsent">{ex.q}<SpeakButton small text={ex.q} /></div>
          <input ref={inputRef} className="gfull" type="text" lang="de" value={input} readOnly={!!res} onChange={(e) => setInput(e.target.value)}
            placeholder="Write the new sentence…" aria-label="Your sentence" autoComplete="off" autoCapitalize="off" spellCheck={false} />
          {!res && <><UmlautBar inputRef={inputRef} onInsert={setInput} /><button className="btn primary" type="submit" disabled={!input.trim()}>Check</button></>}
        </form>
      )}
      {ex.t === "order" && (
        <div>
          <div className="tiles built" lang="de" aria-label="Your sentence">
            {tiles.length ? tiles.map(t => <button key={t.k} type="button" className="tile" disabled={!!res} onClick={() => setTiles(x => x.filter(y => y.k !== t.k))}>{t.w}</button>)
              : <span className="small muted">Tap the words in the right order</span>}
          </div>
          <div className="tiles" lang="de">
            {bank.current[i].filter(t => !tiles.some(y => y.k === t.k)).map(t => <button key={t.k} type="button" className="tile" disabled={!!res} onClick={() => setTiles(x => [...x, t])}>{t.w}</button>)}
          </div>
          {!res && <div className="row"><button type="button" className="btn primary" disabled={tiles.length < bank.current[i].length} onClick={() => check()}>Check</button>
            {tiles.length > 0 && <button type="button" className="btn ghost" onClick={() => setTiles([])}>Start again</button>}</div>}
        </div>
      )}
      {ex.en && !res && ex.t !== "tr" && <div className="small muted">{ex.en}</div>}
      {res && (
        <div className="gres">
          <div className={"fb " + (res.ok ? "ok" : "no")}>{res.ok ? "✓ Richtig! +2" : "✗ Not quite"}{res.note && <span className="muted" style={{ fontWeight: 400 }}> · {res.note}</span>}</div>
          <div lang="de" className="answer"><b>{full}</b><SpeakButton small text={full} /></div>
          {!res.ok && ex.t !== "pick" && <div className="small muted">You wrote: <span lang="de">{Array.isArray(res.picked) ? res.picked.join(" ") : res.picked}</span></div>}
          {ex.en && <div className="small muted">{ex.en}</div>}
          {ex.why && <p className="gwhy">{rich(ex.why)}</p>}
          <div><button type="button" className="btn primary" onClick={next} autoFocus>Next →</button></div>
        </div>
      )}
    </div>
  );
}
const TASK = {
  pick: () => "Pick the right word.",
  gap: () => "Fill the gap.",
  order: () => "Put the words in the right order.",
  tr: (ex) => ex.task || "Change the sentence.",
};
const fill = (q, w, wrong) => {
  const [a, b] = q.split("___");
  return <>{a}<span className={"gslot" + (w ? " on" : "") + (wrong ? " no" : "")}>{w || "…"}</span>{b}</>;
};

/* ---------- use it: the learner's own sentences ---------- */
function UseIt({ l, onBack, onNext }) {
  const ai = useAiReady();
  const [text, setText] = useState(""), [models, setModels] = useState(false);
  if (!l.use) return null;
  return (
    <div className="gbody">
      <p><b>{l.use.task}</b></p>
      <textarea className="writebox" lang="de" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Schreib hier…" aria-label="Your sentences" spellCheck={false} />
      <div className="small muted">{ai ? "Write a few sentences, then ask the AI for tips. It explains; it doesn't give a score." : "Write a few sentences, then compare them with the examples."} Say them aloud too.</div>
      {text.trim().split(/\s+/).length >= 3 && <AskAI label="Get tips from the AI" context={l.title} more={false} body={{ kind: "grammar", id: l.id, text }} />}
      <button type="button" className="btn ghost" onClick={() => setModels(m => !m)}>{models ? "Hide examples" : "Show example answers"}</button>
      {models && (
        <ul className="gsee">
          {l.use.model.map((m, i) => <li key={i}><span lang="de" className="gde">{m}</span><SpeakButton small text={m} /></li>)}
        </ul>
      )}
      {models && l.use.model[0] && <SayIt text={l.use.model[0]} label="Say the first example" />}
      <div className="row gnav">
        <button type="button" className="btn" onClick={onBack}>All steps</button>
        {onNext && <button type="button" className="btn primary" onClick={onNext}>Next step →</button>}
      </div>
    </div>
  );
}
