// Self-hosted AI through Ollama (the "ollama" service in docker-compose.yml).
// Only one model is kept on disk: installing a model first deletes every other one, because the server's disk
// and RAM are small. The AI only explains answers; it never writes the German content or grades answers.
import os from "node:os";
import { statfs } from "node:fs/promises";
import { col } from "./db.js";

const URL_ = () => (process.env.OLLAMA_URL || "http://localhost:11434").replace(/\/$/, "");
export const DEFAULT_MODEL = process.env.AI_MODEL || "gemma4:e4b";
const MODELS_DIR = process.env.OLLAMA_MODELS_DIR || "/ollama-models"; // the model volume, mounted read-only into web
const GB = 1024 ** 3;

// Models that suit this app. size = download, ram = memory needed to run with our short context (both rough, GB).
export const CATALOG = [
  { id: "gemma3:1b", name: "Gemma 3 1B", size: 0.8, ram: 1.5, note: "Fast, but weak explanations. Only for very small servers." },
  { id: "gemma3:4b", name: "Gemma 3 4B", size: 3.3, ram: 4.5, note: "Good explanations. Fits a 6 GB server, slow on 1 CPU." },
  { id: "gemma4:e2b", name: "Gemma 4 E2B", size: 7.2, ram: 8, note: "Newer Gemma, about as good as Gemma 3 4B." },
  { id: "gemma4:e4b", name: "Gemma 4 E4B", size: 9.6, ram: 11, note: "Best of these. Needs about 12 GB RAM or more." },
];
export const MODEL_RE = /^[a-z0-9][a-z0-9._\-/]{0,80}(:[a-z0-9._\-]{1,40})?$/i;

async function ollama(path, { method = "GET", body, timeout = 15000 } = {}) {
  const r = await fetch(URL_() + path, {
    method, headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `AI service answered ${r.status}`);
  return r;
}

// Reads Ollama's streamed answer: one JSON object per line
async function* lines(r) {
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

export const installed = async () => (await (await ollama("/api/tags")).json()).models || [];
const version = async () => (await (await ollama("/api/version", { timeout: 4000 })).json()).version;

// --- which model is active (shared by everyone, kept in meta "ai") ---
const meta = async () => (await (await col("meta")).findOne({ _id: "ai" }))?.value || {};
const setMeta = async (value) => (await col("meta")).updateOne({ _id: "ai" }, { $set: { value } }, { upsert: true });

// The chosen model if it is on disk, otherwise whatever is on disk (e.g. pulled by deploy/ai-model.sh)
async function activeModel(list) {
  const { model } = await meta();
  const names = list.map(m => m.name);
  return names.includes(model) ? model : names[0] || null;
}

// --- the install job (one at a time, kept in memory; survives page reloads, not a server restart) ---
const job = globalThis.__aiJob ||= { state: "idle" };

export async function status() {
  const stt = await sttReady();
  try {
    const list = await installed();
    return { ok: true, model: await activeModel(list), installing: busy() ? job.model : null, stt };
  } catch { return { ok: false, model: null, installing: busy() ? job.model : null, stt }; }
}

// --- speech to text (the "stt" service, Whisper) ---
const STT = () => (process.env.STT_URL || "http://localhost:5003").replace(/\/$/, "");
export async function sttReady() {
  try { return (await fetch(STT() + "/health", { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
}
// Everything the AI page shows about the voice service (also while it is still downloading)
export const STT_MODELS = {
  tiny: "Fastest, often wrong with German words.",
  base: "Fast, OK for clear English.",
  small: "Good with English and German. Recommended.",
  medium: "Better, but about 3 times slower.",
  "large-v3-turbo": "Best quality, slow on a 4-CPU server.",
};
export async function sttInfo() {
  try {
    const r = await fetch(STT() + "/health", { signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    return { reachable: true, ...j, notes: STT_MODELS };
  } catch (e) {
    return { reachable: false, status: "off", error: "The voice service isn't reachable (it may still be starting).", notes: STT_MODELS };
  }
}
// Deletes the voice model on disk first, then downloads the new one (the service does both in the background)
export async function sttSwitch(name) {
  if (!STT_MODELS[name]) throw new Error("Unknown voice model.");
  const r = await fetch(`${STT()}/model?name=${encodeURIComponent(name)}`, { method: "POST", signal: AbortSignal.timeout(5000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Voice service answered ${r.status}`);
}

// audio: the recording from the browser (webm/opus on Chrome, mp4 on Safari); prompt helps Whisper spell German words
export async function transcribe(audio, { lang = "en", prompt = "" } = {}) {
  const q = new URLSearchParams({ lang, prompt: prompt.slice(0, 300) });
  let r;
  try {
    r = await fetch(`${STT()}/transcribe?${q}`, { method: "POST", body: audio, headers: { "Content-Type": "application/octet-stream" }, signal: AbortSignal.timeout(120e3) });
  } catch { throw new Error("The voice service isn't reachable."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Voice service answered ${r.status}`);
  return j;
}

const busy = () => job.state === "deleting" || job.state === "downloading";

// Everything the admin page shows
export async function adminInfo() {
  let disk = null;
  for (const p of [MODELS_DIR, "/"]) {
    try { const s = await statfs(p); disk = { free: s.bavail * s.bsize / GB, total: s.blocks * s.bsize / GB }; break; } catch {}
  }
  const info = { ram: { total: os.totalmem() / GB, free: os.freemem() / GB }, cpus: os.cpus().length, disk, catalog: CATALOG,
    defaultModel: DEFAULT_MODEL, job: { ...job }, usage: await usage().catch(() => null) };
  try {
    const [v, list] = await Promise.all([version(), installed()]);
    return { ...info, stt: await sttInfo(), ok: true, version: v, models: list.map(m => ({ name: m.name, size: m.size / GB })), model: await activeModel(list) };
  } catch (e) {
    return { ...info, stt: await sttInfo(), ok: false, error: "The AI service isn't reachable: " + e.message, models: [], model: null };
  }
}

// Deletes every model on disk, then downloads the new one. Runs in the background; the page polls adminInfo().
export async function install(model) {
  if (!MODEL_RE.test(model || "")) throw new Error("That isn't a valid model name, e.g. gemma3:4b");
  if (busy()) throw new Error(`Already installing ${job.model}. Wait until it finishes.`);
  Object.assign(job, { state: "deleting", model, started: Date.now(), done: 0, total: 0, error: null, removed: [], status: "" });
  // fails early if the AI service is down, before anything is deleted
  try { await installed(); } catch (e) { Object.assign(job, { state: "error", error: e.message }); throw e; }
  run(model).catch(e => Object.assign(job, { state: "error", error: e.message }));
}

async function run(model) {
  for (const m of await installed()) {
    await ollama("/api/delete", { method: "DELETE", body: { model: m.name } });
    job.removed.push(m.name);
  }
  await setMeta({ model: null });
  job.state = "downloading";
  const r = await ollama("/api/pull", { method: "POST", body: { model, stream: true }, timeout: 6 * 3600e3 });
  const parts = {};
  for await (const l of lines(r)) {
    if (l.error) throw new Error(l.error);
    if (l.digest && l.total) { parts[l.digest] = [l.completed || 0, l.total]; }
    const v = Object.values(parts);
    job.done = v.reduce((a, p) => a + p[0], 0); job.total = v.reduce((a, p) => a + p[1], 0);
    job.status = l.status;
  }
  const got = (await installed()).find(m => m.name === model || m.name === model + ":latest");
  if (!got) throw new Error("The download ended but the model isn't there.");
  await setMeta({ model: got.name });
  Object.assign(job, { state: "done", finished: Date.now() });
}

export async function remove(model) {
  if (busy()) throw new Error("Wait until the install finishes.");
  await ollama("/api/delete", { method: "DELETE", body: { model } });
}

// --- asking the model ---

// Thinking models (Gemma 4, Qwen 3) would first "think" silently for a long time; we switch that off.
const caps = globalThis.__aiCaps ||= new Map();
async function canThink(model) {
  if (!caps.has(model)) {
    const s = await (await ollama("/api/show", { method: "POST", body: { model } })).json().catch(() => ({}));
    caps.set(model, (s.capabilities || []).includes("thinking"));
  }
  return caps.get(model);
}

// The server has few CPUs, so only one answer is written at a time; a short queue waits for its turn.
let chain = Promise.resolve(), waiting = 0;
const MAX_WAITING = 3;

// Streams the model's answer as plain text pieces
export async function* chat(messages, { maxTokens = 400 } = {}) {
  if (busy()) throw new Error("The AI model is being installed. Try again when it's done.");
  const model = await activeModel(await installed());
  if (!model) throw new Error("No AI model is installed yet. An admin can install one on the AI page.");
  if (waiting >= MAX_WAITING) throw new Error("The AI is busy with other questions. Try again in a minute.");
  waiting++;
  let release;
  const turn = chain; chain = new Promise(r => (release = r));
  try {
    await turn;
    const think = (await canThink(model)) ? { think: false } : {};
    const r = await ollama("/api/chat", {
      method: "POST", timeout: 5 * 60e3,
      body: { model, messages, stream: true, keep_alive: "30m", ...think,
        options: { temperature: 0.3, num_ctx: 4096, num_predict: maxTokens } },
    });
    for await (const l of lines(r)) {
      if (l.error) throw new Error(l.error);
      if (l.message?.content) yield l.message.content;
    }
  } finally { waiting--; release(); }
}

// Wraps chat() in a text response that the browser reads piece by piece. Problems before the first word
// (no model, busy) come back as a JSON error instead.
export async function streamText(gen, onDone) {
  let first;
  try { first = await gen.next(); }
  catch (e) { return Response.json({ error: e.message }, { status: 503 }); }
  const enc = new TextEncoder();
  let text = "";
  return new Response(new ReadableStream({
    async pull(ctl) {
      try {
        const { value, done } = first || await gen.next();
        first = null;
        if (done) { onDone?.(text); return ctl.close(); }
        text += value; ctl.enqueue(enc.encode(value));
      } catch (e) { ctl.enqueue(enc.encode(`\n\n⚠️ ${e.message}`)); ctl.close(); }
    },
    cancel() { gen.return?.(); },
  }), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}

// --- prompts ---

const RULES = `Rules:
- Write simple English, at most 140 words, as 3 to 5 short bullet points starting with "- ".
- Quote the German words you talk about, in "quotes", and say what each one means.
- Explain WHY the German works this way (word order, case, verb form, article rule), not only what is different.
- Never invent grammar rules. If you are not sure, say so. If something is just an exception to learn, say that honestly.
- The facts you are given (answers, forms, articles) are checked and correct. Never contradict them.
- No greeting and no summary at the end.
Later the student may ask follow-up questions. Answer them about German, in simple English, at most 180 words.
You may give short example sentences, but only simple, correct German. If a question is not about German, say you can only help with German.`;
const TEACHER = `You are a patient German teacher. Your student speaks English and is at level A1 to A2, preparing for the B1 exam.`;
const SYSTEM = `${TEACHER}\nOnly talk about this sentence.\n${RULES}`;
const SYSTEM_WORD = `${TEACHER}\nOnly talk about this word and how it is used.\n${RULES}`;

export function sentencePrompt(s, answer, result, grammar = {}) {
  const topics = (s.tags || []).map(t => grammar[t]?.title).filter(Boolean).join(", ");
  const user = [
    `German sentence: ${s.de}`,
    `Accepted English translations: ${s.en.join(" | ")}`,
    answer ? `Student's answer: ${answer}` : "The student didn't know the answer.",
    answer ? `The app graded it as: ${result === "almost" ? "almost right" : "wrong"}.` : "",
    s.note ? `Teacher's grammar note: ${s.note}` : "",
    topics ? `Grammar topics: ${topics}` : "",
    "",
    answer ? "Explain what is different or wrong in the student's answer, and how the German sentence works."
      : "Explain how the German sentence works, word by word where it helps.",
  ].filter(x => x !== "").join("\n");
  return [{ role: "system", content: SYSTEM }, { role: "user", content: user }];
}

const TYPE = { n: "noun", v: "verb", w: "word (adjective, adverb or other)", p: "phrase" };
// Everything the database knows about a word, so the model works from checked facts
export function wordFacts(w, { hint, conj } = {}) {
  const de = w.t === "n" ? `${w.art} ${w.de}` : w.de;
  return [
    `German: ${de} (${TYPE[w.t] || "word"})`,
    `English: ${w.en}`,
    w.t === "n" ? `Article: ${w.art}` : "",
    w.t === "n" ? `Plural: ${w.pl === "-" ? "no plural" : w.pl === "(pl)" ? "it is only used in the plural" : "die " + w.pl}` : "",
    w.t === "v" ? `Forms: er ${w.pres} (present), er ${w.prat} (Präteritum), er ${w.perf} (Perfekt)` : "",
    conj ? `Present tense: ${conj}` : "",
    w.ex ? `Example: ${w.ex}${w.exEn ? ` = ${w.exEn}` : ""}` : "",
    hint ? `Article rule from the app: ${hint}` : "",
    w.hint ? `Memory hint: ${w.hint}` : "",
  ].filter(Boolean).join("\n");
}

// mode: learn (flashcard), article, plural, verb, word (word list). answer: what the student typed or picked.
export function cardPrompt(w, mode, answer, facts) {
  const a = String(answer || "").trim();
  const ask = {
    learn: a ? `On a flashcard the student answered "${a}". Say if that is right, then help them remember the word: what it means, how it is used, and a memory trick if there is a good one.`
      : "On a flashcard the student didn't know this word. Help them remember it: what it means, how it is used, and a memory trick if there is a good one.",
    article: `The student had to choose der, die or das and picked "${a}". Explain why the article is "${w.art}": use the rule if one fits, otherwise say it is one to learn by heart and give a memory trick.`,
    plural: `The student had to write the plural. Their answer: ${a || "(nothing)"}. Explain how this plural is built, and if there is a pattern that helps with similar words.`,
    verb: `The student had to write verb forms. Their answers: ${a || "(nothing)"}. Explain how these forms are built: vowel change or not, regular or irregular, and why Perfekt uses "hat" or "ist".`,
    word: "Explain this word: what it means, when to use it, which words often go with it, and one or two simple example sentences.",
  }[mode] || "Explain this word.";
  return [{ role: "system", content: SYSTEM_WORD }, { role: "user", content: `${facts}\n\n${ask}` }];
}

// Writing practice: tips on an email or forum post. The model never scores it.
export function writePrompt(task, text) {
  const system = `${TEACHER}
The student wrote a text for a B1 writing task. Give helpful tips, not a score or a grade.
Rules:
- Write simple English, at most 220 words, as short bullet points starting with "- ".
- First say which points of the task the text covers and which are missing.
- Then list up to 5 important mistakes: quote the wrong German in "quotes" and give the corrected German, with a very short reason.
- Then give one tip that would make the text sound more like B1 (for example a connector like "weil", "deshalb" or "trotzdem", or a polite formula).
- Only correct real mistakes. If you are not sure something is wrong, don't mention it.
- No greeting and no summary at the end.
Later the student may ask follow-up questions about the text. Answer in simple English, at most 180 words.`;
  const user = [
    `Task (${task.part}, about ${task.words} words): ${task.de}`,
    task.points.length ? `Points to cover:\n${task.points.map(p => "- " + p).join("\n")}` : "Points to cover: give an opinion with reasons and an example.",
    `Task in English: ${task.en}`, "",
    `The student's text (${text.split(/\s+/).filter(Boolean).length} words):`, text,
  ].join("\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}

// Grammar lesson ("Use it"): tips on the learner's own sentences with one grammar step. Never a score.
// The rule and table come from the stored lesson, not from the browser.
export function grammarPrompt(l, text) {
  const system = `${TEACHER}
The student is learning one grammar step and wrote their own German sentences with it. Give helpful tips, not a score or a grade.
Rules:
- Write simple English, at most 180 words, as short bullet points starting with "- ".
- Go through the sentences in order. Say if each one uses this grammar step correctly.
- If a sentence has a mistake, quote the wrong German in "quotes", give the corrected German and a very short reason.
- Only correct real mistakes. If you are not sure something is wrong, don't mention it.
- No greeting and no summary at the end.
Later the student may ask follow-up questions. Answer in simple English, at most 150 words.`;
  const user = [
    `Grammar step ${l.step}: ${l.title} (${l.level})`,
    `Rule: ${l.rule.join(" ").replace(/\*\*/g, "")}`,
    l.table ? `Table: ${[l.table.head, ...l.table.rows].map(r => r.join(" | ")).join("; ")}` : "",
    l.use ? `Task: ${l.use.task}` : "", "",
    "The student's sentences:", text,
  ].filter(x => x !== null).join("\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}

// Speaking partner: a role play in simple German. Each reply: German, then "EN:" translation, maybe "Tipp:".
export function talkPrompt(t) {
  const system = `You are ${t.role}. You are talking with a student of German (level A2, preparing for the B1 exam).
Situation: ${t.title} (${t.en})
Rules:
- Speak only simple German (A2 to B1): short sentences, common words, 1 to 3 sentences per turn.
- Stay in your role and keep the conversation going: end each turn with one question.
- After your German, write one line that starts with "EN:" and gives the English translation of your German.
- If the student's last message has a clear grammar or word mistake, add one line that starts with "Tipp:" with the corrected German sentence and a very short reason in English. Otherwise write no Tipp line.
- Nothing else: no lists, no notes, no emojis.`;
  return [{ role: "system", content: system }, { role: "user", content: "(The conversation starts. Say your first line.)" }];
}
export const TALK_FEEDBACK = `(Stop the role play now.) In simple English, give me feedback on my German in this conversation:
up to 5 bullet points starting with "- " with my most important mistakes (quote my German and give the corrected German),
then one bullet point about what I did well. At most 180 words. Don't continue the role play.`;

// Weak spots: the words and sentences the student missed most. The model looks for patterns.
export function weakPrompt(words, sentences) {
  const system = `${TEACHER}
You get a list of the words and sentences the student got wrong most often recently. Find patterns and help.
Rules:
- Write simple English, at most 220 words, as short bullet points starting with "- ".
- Name 2 or 3 patterns you see (for example: many die-nouns ending in -e, irregular Perfekt with "ist", dative after "mit"). Quote the German words.
- For each pattern give the rule in one or two sentences and one memory tip.
- Only name a pattern if at least two items show it. Never invent rules. The facts in the list are correct.
- End with one bullet: what to practise this week, and on which page of the app (Flashcards, Articles, Plurals, Verbs, Sentences).
Later the student may ask follow-up questions. Answer in simple English, at most 180 words.`;
  const user = [
    words.length ? "Words missed most (with what was missed):" : "No words missed often.",
    ...words.map(x => `- ${x.w.t === "n" ? x.w.art + " " : ""}${x.w.de} = ${x.w.en}${x.w.t === "n" && x.w.pl && x.w.pl !== "-" && x.w.pl !== "(pl)" ? ` (plural die ${x.w.pl})` : ""}${x.w.t === "v" ? ` (${x.w.pres}, ${x.w.prat}, ${x.w.perf})` : ""}: missed ${x.misses.join(", ")}`),
    "",
    sentences.length ? "Sentences translated wrong recently:" : "",
    ...sentences.map(x => `- ${x.s.de} = ${x.s.en[0]}${x.s.note ? ` (grammar: ${x.s.note})` : ""}`),
  ].filter((l, i) => l !== "" || i).join("\n");
  return [{ role: "system", content: system }, { role: "user", content: user }];
}

export const MORE = "Please explain this in more detail, step by step. Go through the German sentence word by word and give one more simple example sentence that uses the same grammar.";

// Earlier turns of the conversation, sent back by the browser: alternating answer/question, short, at most 8.
// Only the last few are kept so the prompt stays small on a CPU.
export function followUps(history, keep = 8) {
  if (!Array.isArray(history)) return [];
  const turns = history.slice(-keep).map(m => ({ role: m?.role === "user" ? "user" : "assistant", content: String(m?.content || "").slice(0, 2000) }))
    .filter(m => m.content.trim());
  // must start with the model's answer and alternate, as the chat format expects
  const ok = turns.filter((m, i) => m.role === (i % 2 === 0 ? "assistant" : "user"));
  return ok.length % 2 ? ok : ok.slice(0, -1); // ends with an answer, so the new question follows it
}

// --- small helpers for routes ---

// Answers to the same question are kept, so asking twice costs nothing
const cache = globalThis.__aiCache ||= new Map();
export const cached = (key) => cache.get(key);
export function remember(key, text) {
  if (!text || text.includes("⚠️")) return;
  cache.set(key, text);
  if (cache.size > 500) cache.delete(cache.keys().next().value);
}

// At most 40 questions per user per hour (1 CPU: keeps one person from blocking everyone)
const uses = globalThis.__aiUses ||= new Map();
export function allow(u, limit = 40) {
  const now = Date.now(), list = (uses.get(u) || []).filter(t => now - t < 3600e3);
  if (list.length >= limit) return false;
  list.push(now); uses.set(u, list); return true;
}

// --- usage numbers and ratings (shown on the AI page) ---
const today = () => new Date().toISOString().slice(0, 10);
// kind: sentence, card, word, write, talk, weak; cached = answered from the cache (no CPU used)
export async function logUse(kind, { cached = false } = {}) {
  try { await (await col("ailog")).updateOne({ _id: today() }, { $inc: { [kind]: 1, ...(cached ? { cached: 1 } : {}) } }, { upsert: true }); } catch {}
}
export async function rate(u, { kind, ref, q, a, vote }) {
  const doc = { _id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, u, at: Date.now(), vote: vote > 0 ? 1 : -1,
    kind: String(kind || "").slice(0, 20), ref: String(ref || "").slice(0, 200), q: String(q || "").slice(0, 500), a: String(a || "").slice(0, 3000) };
  await (await col("airate")).insertOne(doc);
}
export async function usage(days = 14) {
  const since = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
  const log = (await (await col("ailog")).find({}).toArray()).filter(d => d._id >= since).sort((a, b) => a._id < b._id ? 1 : -1);
  const total = {};
  for (const d of log) for (const [k, v] of Object.entries(d)) if (k !== "_id") total[k] = (total[k] || 0) + v;
  const rates = (await (await col("airate")).find({}).toArray()).sort((a, b) => b.at - a.at);
  return { days, total, today: log.find(d => d._id === today()) || {}, up: rates.filter(r => r.vote > 0).length,
    down: rates.filter(r => r.vote < 0).length, bad: rates.filter(r => r.vote < 0).slice(0, 10) };
}
