// Grammar lessons (the 40-step A1 to B1 path): answer checking, the review schedule and small text helpers.
// Pure functions, used by the Grammar page and by the server, so both work out the same result.
import { DAY } from "./srs.js";

export const STAGES = {
  1: { title: "The sentence engine", level: "A1" },
  2: { title: "The verb bracket", level: "A1" },
  3: { title: "Cases in full", level: "A2" },
  4: { title: "Joining sentences", level: "A2" },
  5: { title: "Complex sentences", level: "B1" },
  6: { title: "Exam grammar", level: "B1" },
};
export const PASS = 0.8;          // 8 of 10 right on the first try marks a step done
export const SCREENS = ["See it", "Notice", "Rule", "Practice", "Use it"];
const IVL = [1, 3, 7, 14, 30];     // days until a done step comes back for review

// A lesson has content when its exercises are written; the others show as "coming soon" on the path.
export const ready = (l) => !!(l && l.practice && l.practice.length);

/* ---------- checking typed answers ---------- */
const clean = (s) => String(s || "").trim().replace(/[„“”"]/g, "").replace(/\s+/g, " ").replace(/\s*([.,!?;:])\s*/g, "$1 ").replace(/[.!?]\s*$/, "").trim();
const fold = (s) => clean(s).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
// Returns {ok, note}. Capital letters and umlauts written as ae/oe/ue count as right, with a note.
export function checkText(input, answers) {
  const a = clean(input);
  if (!a) return { ok: false };
  if (answers.some(x => clean(x) === a)) return { ok: true };
  if (answers.some(x => fold(x) === fold(a))) return { ok: true, note: "Check capitals and umlauts." };
  return { ok: false };
}
// Word tiles: the order the learner built, compared with every accepted order
export function checkOrder(tiles, answers) {
  return { ok: answers.some(x => fold(x) === fold(tiles.join(" "))) };
}
// The tiles of a word-order exercise: the words of the first answer, without the final full stop
export const tilesOf = (ex) => clean(ex.a[0]).split(" ");
// Answers as a list (a pick has one answer string, the others a list)
export const answersOf = (ex) => Array.isArray(ex.a) ? ex.a : [ex.a];
export function checkExercise(ex, input) {
  if (ex.t === "pick") return { ok: input === ex.a };
  if (ex.t === "order") return checkOrder(input, ex.a);
  return checkText(input, ex.a);
}

/* ---------- marked example sentences ---------- */
// "Ich wohn[e] in Berlin." -> words, each a list of parts {text, mark}. Brackets mark the part to notice.
export function markedWords(de) {
  const parts = [];
  String(de).split(/(\[[^\]]*\])/).forEach(p => { if (p) parts.push(p.startsWith("[") ? { text: p.slice(1, -1), mark: true } : { text: p, mark: false }); });
  const words = [[]];
  for (const p of parts) {
    const bits = p.text.split(" ");
    bits.forEach((b, i) => { if (i > 0) words.push([]); if (b) words.at(-1).push({ text: b, mark: p.mark }); });
  }
  return words.filter(w => w.length);
}
export const plain = (de) => String(de).replace(/[[\]]/g, "");

/* ---------- progress ---------- */
// prev: the stored progress of one step {best, done, streak, due, n}. A check is the practice at the end of a
// lesson; a review is a mixed round later. Returns the new progress.
export function scheduleStep(prev, { right, total, mode }, now = Date.now()) {
  const p = { best: 0, done: false, streak: 0, n: 0, ...(prev || {}) };
  const score = total ? right / total : 0;
  p.n++; p.last = now;
  if (mode === "check") {
    p.best = Math.max(p.best, Math.round(score * 100));
    if (score >= PASS) { p.done = true; p.streak = 0; p.due = now + IVL[0] * DAY; }
  } else if (p.done) {
    p.streak = score === 1 ? Math.min(IVL.length - 1, p.streak + 1) : 0;
    p.due = now + IVL[p.streak] * DAY;
  }
  return p;
}

// Up to n exercises from done steps for a review round: steps that are due first, then the oldest ones.
export function pickReview(lessons, prog, n = 10, now = Date.now()) {
  const done = lessons.filter(l => ready(l) && prog[l.id]?.done);
  if (!done.length) return [];
  const due = done.filter(l => (prog[l.id].due || 0) <= now);
  const pool = (due.length ? due : done).sort((a, b) => (prog[a.id].due || 0) - (prog[b.id].due || 0)).slice(0, 5);
  const per = Math.max(2, Math.ceil(n / pool.length));
  const out = pool.flatMap(l => shuffle(l.practice).slice(0, per).map(ex => ({ ...ex, lesson: l.id })));
  return shuffle(out).slice(0, n);
}
export const dueCount = (lessons, prog, now = Date.now()) => lessons.filter(l => ready(l) && prog[l.id]?.done && (prog[l.id].due || 0) <= now).length;

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Which Verbs-page forms are unlocked: the Verbs page only asks forms from steps the learner has finished.
export const VERB_UNLOCK = { pres: 6, perf: 13, prat: 28 };
// A step without a written lesson yet doesn't lock anything.
export function unlockedForms(lessons, prog) {
  const at = (s) => lessons.find(l => l.step === s);
  return Object.fromEntries(Object.entries(VERB_UNLOCK).map(([k, s]) => [k, !at(s) || !(at(s).ready ?? ready(at(s))) || !!prog[at(s).id]?.done]));
}
