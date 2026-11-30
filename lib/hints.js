// Article hints: ending rules, compound words, and the word's own memory hint.
const DAYS = ["montag","dienstag","mittwoch","donnerstag","freitag","samstag","sonntag","sonnabend"];
const MONTHS = ["januar","februar","märz","april","mai","juni","juli","august","september","oktober","november","dezember"];
const SEASONS = ["frühling","sommer","herbst","winter"];
const WEATHER = ["regen","schnee","wind","nebel","sturm","hagel","frost","donner","blitz"];
const DIRS = ["norden","süden","osten","westen"];
// Each rule: re = the ending (or whole word) it looks at, matched on the lowercase last word; that match is
// what gets highlighted. not = words the ending matches by accident. rel "often" rules are too weak to
// highlight early (they only help after a wrong answer).
const W = (list) => new RegExp("^(" + list.join("|") + ")$");
const ART_RULES = [
  { re: W(DAYS), art: "der", rule: "Days of the week are der", rel: "always" },
  { re: W(MONTHS), art: "der", rule: "Months are der", rel: "always" },
  { re: W(SEASONS), art: "der", rule: "Seasons are der", rel: "always" },
  { re: W(WEATHER), art: "der", rule: "Weather words (Regen, Schnee, Wind) are der", rel: "almost always" },
  { re: W(DIRS), art: "der", rule: "Compass directions are der", rel: "always" },
  { re: /(chen|lein)$/, not: /kuchen$/, art: "das", rule: "-chen / -lein (small things) are das", rel: "always" },
  { re: /(ung|heit|keit|schaft)$/, art: "die", rule: "-ung, -heit, -keit, -schaft are die", rel: "always" },
  { re: /ion$/, not: /stadion$/, art: "die", rule: "-ion is die", rel: "almost always" },
  { re: /tät$/, art: "die", rule: "-tät is die", rel: "always" },
  { re: /ei$/, min: 4, art: "die", rule: "-ei is die (Bäckerei, Polizei)", rel: "almost always" },
  { re: /ie$/, min: 4, not: /knie$/, art: "die", rule: "-ie is die (Familie, Biologie)", rel: "almost always" },
  { re: /(?<=[^e])ik$/, art: "die", rule: "-ik is die (Musik, Politik)", rel: "usually" },
  { re: /(?<=[^e])ur$/, min: 5, art: "die", rule: "-ur is die (Natur, Kultur)", rel: "usually" },
  { re: /(enz|anz)$/, art: "die", rule: "-enz / -anz are die", rel: "usually" },
  { re: /(?<=(er|ist|ant|ent|ör|är|arzt|ärzt|chef|freund|nachbar|koch|köch|kolleg))in$/, art: "die", rule: "-in for a woman (Lehrerin) is die", rel: "always" },
  { re: /(ling|ismus)$/, not: /recycling$/, art: "der", rule: "-ling, -ismus are der", rel: "always" },
  { re: /(ist|ant)$/, min: 6, not: /restaurant$/, art: "der", rule: "-ist / -ant (people) are der", rel: "usually" },
  { re: /(ment|(?<=[^at])um)$/, min: 5, art: "das", rule: "-ment, -um are das (Dokument, Zentrum)", rel: "usually" },
  { re: /nis$/, art: "das", rule: "-nis is mostly das (Ergebnis); some are die (Erlaubnis)", rel: "often" },
  { re: /ma$/, art: "das", rule: "-ma is mostly das (Thema, Klima)", rel: "often" },
  { re: /o$/, art: "das", rule: "Many words ending in -o are das (Auto, Kino, Büro)", rel: "often" },
  { re: /en$/, verbNoun: true, not: /(husten|schnupfen|frieden|regen|norden|süden|osten|westen|rücken|magen|garten|nutzen)$/, art: "das", rule: "A verb used as a noun is das (das Essen, das Schwimmen)", rel: "always" },
  { re: /(ig|ich|ling|or)$/, min: 4, not: /recycling$/, art: "der", rule: "-ig, -ich, -or are usually der (Honig, Teppich, Motor)", rel: "usually" },
  // Men ending in -e (many are n-declension or adjectives used as nouns): checked before the -e rule
  { re: /(erwachsene|jugendliche|verwandte|bekannte|beamte|angestellte|abgeordnete|vorgesetzte|angehörige|^(kunde|neffe|zeuge|junge|kollege|franzose|experte|türke|pole|russe|grieche|chinese|laie|bote|löwe|affe|hase|riese))$/, art: "der", rule: "A man (or male animal) ending in -e is der (der Kunde, der Neffe, der Bekannte)", rel: "always", whole: true },
  { re: /(?<=[^e])e$/, not: /(phone|office|service)$/, art: "die", rule: "Most nouns ending in -e are die (about 90%)", rel: "usually" },
];
const ruleMatch = (r, x, w) => {
  if ((r.min && x.length < r.min) || (r.not && r.not.test(x)) || (r.verbNoun && w.pl !== "-")) return null;
  const m = x.match(r.re);
  return m ? (r.whole ? x.length : m[0].length) : null;
};
export const ART_MNEMO = { der: "🔵 der: picture it as a man / something blue", die: "🔴 die: picture it as a woman / something red", das: "🟢 das: picture it as a child / something green" };
const ARTS = ["der", "die", "das"];

// Words that end in another noun by accident (Sp-ort, Mitg-lied): never split inside them
const NO_SPLIT = ["sport", "gleis", "mitglied", "beschwerde", "schriftsteller", "bescheinigung", "programm"];

// find a known noun that this noun ends with (Kühlschrank -> Schrank)
export function compoundPart(w, words) {
  const x = w.de.toLowerCase(); let best = null;
  const keep = NO_SPLIT.find(f => x.endsWith(f));
  for (const o of words) {
    if (o.t !== "n" || o.id === w.id || o.pl === "(pl)" || !ARTS.includes(o.art) || o.de.includes(" ")) continue;
    const y = o.de.toLowerCase();
    if (y.length >= 3 && x.length - y.length >= 2 && x.endsWith(y) && !(keep && keep.length > y.length) && (!best || y.length > best.de.length)) best = o;
  }
  return best;
}

export function artHint(w, words) {
  const x = w.de.split(/[\s-]/).pop().toLowerCase();
  let r = null, part = null;
  if (/^(mann|vater|bruder|sohn|onkel|opa|großvater|junge|herr|freund|kollege)$/.test(x)) r = { rule: "Male people are der", ruleArt: "der", rel: "always", hl: x.length };
  else if (/^(frau|mutter|schwester|tochter|tante|oma|großmutter|dame)$/.test(x)) r = { rule: "Female people are die", ruleArt: "die", rel: "always", hl: x.length };
  else {
    part = compoundPart(w, words);
    // A different article almost always means a false split (Se-kunde, Ant-wort), so ignore it
    if (part && part.art !== w.art) part = null;
    if (part) r = { rule: `Compound word: the last part decides (${part.art} ${part.de} → ${w.art} ${w.de})`, ruleArt: part.art, rel: "always", hl: part.de.length };
  }
  if (!r) for (const R of ART_RULES) { const n = ruleMatch(R, x, w); if (n) { r = { rule: R.rule, ruleArt: R.art, rel: R.rel, hl: n }; break; } }
  return { ...(r || { rule: null }), fits: r ? r.ruleArt === w.art : false, part, own: w.hint || "" };
}

// What the drills need: which letters of w.de to highlight, and whether to do it before the first answer.
// Exceptions never get a highlight: it would point at the wrong article.
export function artCue(w, words) {
  if (!w || w.t !== "n" || !ARTS.includes(w.art)) return null;
  const h = artHint(w, words);
  if (!h.rule) return null;
  const end = w.de.length;
  return { ...h, start: end - h.hl, end, early: h.fits && h.rel !== "often" };
}

// Shown after the first wrong article. null = no useful rule, so just show the answer.
export function retryHint(cue, wrong) {
  if (!cue) return null;
  if (cue.fits) return cue.part ? `Look at the last part: which article does "${cue.part.de}" have?` : `${cue.rule} (${cue.rel}).`;
  if (wrong === cue.ruleArt) return `Careful: the rule "${cue.rule}" points to ${cue.ruleArt}, but this word is an exception.`;
  return null;
}

// Text shown before answering
export function hintBefore(w, words) {
  const h = artHint(w, words);
  if (h.part) return `Compound word: the last part decides. Which article does "${h.part.de}" have?`;
  if (h.rule) return `${h.rule} (${h.rel})`;
  return "No ending rule for this one. Learn it as a pair with its colour and say it out loud 3 times.";
}

// Structured explanation shown after answering
export function hintAfter(w, words) {
  if (w.t !== "n" || !ARTS.includes(w.art)) return null;
  const h = artHint(w, words);
  let kind = "mnemo", text = ART_MNEMO[w.art];
  if (h.rule && h.fits) { kind = "rule"; text = h.rule + "."; }
  else if (h.rule) { kind = "exception"; text = `Exception: ${h.rule.replace(/ (are|is) .*$/, "")} usually takes ${h.ruleArt}, but this one is ${w.art}.`; }
  return { kind, text, own: h.own };
}
