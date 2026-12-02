"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DAY, dayKey, schedule } from "@/lib/srs";
import { pointsFor } from "@/lib/sentences";
import { scheduleStep } from "@/lib/grammar";

const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

async function post(url, body, method = "POST") {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 401 && !url.startsWith("/api/auth/")) window.dispatchEvent(new Event("gv-logged-out"));
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}

export function StoreProvider({ children }) {
  const [auth, setAuth] = useState(null);   // { user } or { user: null, setup, signup, legacyCards }
  const [data, setData] = useState(null);   // { words, weeks }
  const [state, setState] = useState(null); // { settings, cards, quiz, log }
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(0);
  const stateRef = useRef(null);
  stateRef.current = state;

  const load = useCallback(async () => {
    try {
      const me = await fetch("/api/auth/me").then(r => r.json());
      if (me.error) throw new Error(me.error);
      setAuth(me);
      if (!me.user) { setData(null); setState(null); setError(null); return; }
      const [w, s] = await Promise.all([fetch("/api/words").then(r => r.json()), fetch("/api/state").then(r => r.json())]);
      if (w.error || s.error) throw new Error(w.error || s.error);
      setData(w); setState(s); setError(null);
    } catch (e) { setError("Can't reach the database. Is Docker running? (" + e.message + ")"); }
  }, []);
  useEffect(() => { load(); }, [load]);
  // Coming back to the app (another tab, the phone was locked, practice on another device): fetch progress
  // again, so cards already reviewed elsewhere don't show up as due from an old copy.
  useEffect(() => {
    let hidden = 0;
    const f = async () => {
      if (document.visibilityState === "hidden") { hidden = Date.now(); return; }
      if (!hidden || Date.now() - hidden < 10000 || !stateRef.current) return;
      hidden = 0;
      try {
        const s = await fetch("/api/state").then(r => r.json());
        if (!s.error && stateRef.current) setState(s);
      } catch { /* offline: keep what we have */ }
    };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  // A save that comes back "please log in" (login expired) shows the login screen again
  useEffect(() => { const f = () => load(); window.addEventListener("gv-logged-out", f); return () => window.removeEventListener("gv-logged-out", f); }, [load]);

  const logout = useCallback(async () => { await post("/api/auth/logout", {}).catch(() => {}); await load(); }, [load]);

  const track = useCallback((p) => { setSaving(n => n + 1); p.catch(e => setError("Save failed: " + e.message)).finally(() => setSaving(n => n - 1)); }, []);

  const derived = useMemo(() => {
    if (!data || !state) return null;
    const byId = Object.fromEntries(data.words.map(w => [w.id, w]));
    const weekNums = Object.keys(data.weeks).map(Number).sort((a, b) => a - b);
    const maxWeek = weekNums.at(-1) || 1;
    const start = new Date(state.settings.startDate + "T00:00:00");
    const dateWeek = Math.max(1, Math.min(maxWeek, Math.floor((Date.now() - start) / (7 * DAY)) + 1));
    const curWeek = state.settings.weekOverride ? Math.min(maxWeek, state.settings.weekOverride) : dateWeek;
    return { byId, weekNums, maxWeek, dateWeek, curWeek };
  }, [data, state]);

  const grade = useCallback((id, g, pts = 0) => {
    const s = stateRef.current, day = dayKey();
    const isNew = !s.cards[id];
    const card = schedule(s.cards[id], g); card.reps = (card.reps || 0) + 1; card.last = Date.now();
    const ok = g > 0;
    const L = { rev: 0, nw: 0, ok: 0, bad: 0, quiz: 0, quizOk: 0, ...(s.log[day] || {}) };
    L.rev++; if (isNew) L.nw++; if (ok) L.ok++; else L.bad++; L.pts = (L.pts || 0) + pts;
    setState({ ...s, cards: { ...s.cards, [id]: card }, log: { ...s.log, [day]: L } });
    // The server schedules from its own copy; keep what it saved (it differs if this tab had old data)
    track(post("/api/review", { id, g, day, pts }).then(r => {
      if (r.card && stateRef.current) setState(cur => ({ ...cur, cards: { ...cur.cards, [id]: r.card } }));
    }));
    return card;
  }, [track]);

  const quizResult = useCallback((id, kind, ok) => {
    const s = stateRef.current, day = dayKey();
    const q = { ...(s.quiz[id] || {}) }; const r = { 0: 0, 1: 0, ...(q[kind] || {}) }; r[ok ? 0 : 1]++; q[kind] = r;
    const L = { rev: 0, nw: 0, ok: 0, bad: 0, quiz: 0, quizOk: 0, ...(s.log[day] || {}) }; L.quiz++; if (ok) { L.quizOk++; L.pts = (L.pts || 0) + 2; }
    setState({ ...s, quiz: { ...s.quiz, [id]: q }, log: { ...s.log, [day]: L } });
    track(post("/api/quiz", { id, kind, ok, day }));
  }, [track]);

  // One sentence answer: p = its new schedule, level/run = the learner's adaptive level after it, own = answer marked right
  const sentenceResult = useCallback((s, result, p, { level, run, own } = {}) => {
    const st = stateRef.current, day = dayKey();
    const pts = pointsFor(s.lv, result);
    const L = { rev: 0, nw: 0, ok: 0, bad: 0, quiz: 0, quizOk: 0, ...(st.log[day] || {}) };
    L.sent = (L.sent || 0) + 1; if (result === "right") L.sentOk = (L.sentOk || 0) + 1; L.pts = (L.pts || 0) + pts;
    const prev = st.sent?.[s.id] || {};
    const mine = own ? [...new Set([...(prev.own || []), own])].slice(-10) : prev.own || [];
    setState({ ...st, sent: { ...(st.sent || {}), [s.id]: { ...p, own: mine } }, log: { ...st.log, [day]: L },
      settings: level ? { ...st.settings, sentLevel: level, sentRun: run || "" } : st.settings });
    track(post("/api/sentence", { id: s.id, result, p, day, level, run, own }));
  }, [track]);

  // One grammar practice result (a lesson's check, or that lesson's part of a review round). +2 points per right answer.
  const grammarResult = useCallback((id, right, total, mode) => {
    const st = stateRef.current, day = dayKey();
    const L = { rev: 0, nw: 0, ok: 0, bad: 0, quiz: 0, quizOk: 0, ...(st.log[day] || {}) };
    L.gram = (L.gram || 0) + total; L.gramOk = (L.gramOk || 0) + right; L.pts = (L.pts || 0) + right * 2;
    const p = scheduleStep(st.gram?.[id], { right, total, mode });
    setState({ ...st, gram: { ...(st.gram || {}), [id]: p }, log: { ...st.log, [day]: L } });
    track(post("/api/grammar", { id, right, total, mode, day }).then(r => {
      if (r.p && stateRef.current) setState(cur => ({ ...cur, gram: { ...(cur.gram || {}), [id]: r.p } }));
    }));
    return p;
  }, [track]);

  const updateSettings = useCallback((patch) => {
    const s = stateRef.current;
    setState({ ...s, settings: { ...s.settings, ...patch } });
    track(post("/api/settings", patch, "PUT"));
  }, [track]);

  const value = { auth, user: auth?.user || null, logout, data, state, derived, error, saving, reload: load, grade, quizResult, sentenceResult, grammarResult, updateSettings, post };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ---------- helpers used by pages ---------- */
export function totalPoints(state) { return Object.values(state.log).reduce((s, l) => s + (l.pts || 0), 0); }
export function wordStatus(state, id) {
  const c = state.cards[id];
  if (!c) return "new";
  if (c.s === "learn") return "learning";
  return c.ivl >= 21 ? "mature" : "learned";
}

export function scopeWords(scope, data, state, derived) {
  const c = derived.curWeek, W = data.words;
  if (scope === "cur") return W.filter(w => w.week === c);
  if (scope === "upto") return W.filter(w => w.week <= c);
  if (scope === "started") return W.filter(w => state.cards[w.id]);
  if (scope === "weak") return W.filter(w => { const q = state.quiz[w.id]; return q && Object.values(q).some(r => (r[1] || 0) > 0 && (r[1] || 0) >= (r[0] || 0) / 2); });
  if (scope.startsWith("w")) return W.filter(w => w.week === +scope.slice(1));
  return W;
}

// Drill rounds (articles, plurals, verbs): every word comes once per round, so a word you got right doesn't
// come back a few cards later. Words often missed before sit earlier in the round (weighted shuffle).
// A wrong answer puts the word back AGAIN cards later, until it's answered right.
const AGAIN = 4;
export function newRound(list, kind, quiz, avoidId) {
  const weight = (w) => { const r = quiz[w.id]?.[kind] || {}; return 1 + Math.min(4, Math.max(0, (r[1] || 0) * 2 - (r[0] || 0))); };
  const ids = list.map(w => ({ id: w.id, key: Math.random() ** (1 / weight(w)) })).sort((a, b) => b.key - a.key).map(x => x.id);
  if (ids.length > 1 && ids[0] === avoidId) ids.push(ids.shift()); // don't start with the word just shown
  return ids;
}
// Takes the next word from the deck ({ids, size}); starts a new round when it's empty. Returns the word or null.
export function drawCard(deck, list, kind, quiz, avoidId) {
  const byId = new Map(list.map(w => [w.id, w]));
  deck.ids = deck.ids.filter(id => byId.has(id));
  if (!deck.ids.length) {
    deck.ids = newRound(list, kind, quiz, avoidId); deck.size = deck.ids.length;
    // the round's last word was missed: it comes back early in the new round, but not straight away
    if (deck.carry && byId.has(deck.carry)) { deck.ids = deck.ids.filter(id => id !== deck.carry); deck.ids.splice(Math.min(AGAIN, deck.ids.length), 0, deck.carry); }
    deck.carry = null;
  }
  const id = deck.ids.shift();
  return id ? byId.get(id) : null;
}
export function missedCard(deck, id) {
  if (!deck.ids.length) deck.carry = id;
  else if (!deck.ids.includes(id)) deck.ids.splice(Math.min(AGAIN, deck.ids.length), 0, id);
}
