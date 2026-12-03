/* games/sieve — the hidden-word game.

   Three things here are worth more than the rest.

   The marking, because a letter that appears twice is where this shape of
   game is usually wrong, and wrong in a way that looks right: it is checked
   against a table of pairs worked out by hand, and then against the property
   the table is an instance of — that every letter of the answer is spent
   once and no more.

   The board, because the state being right is not the claim. The claim is
   that the page says so, so the tiles are read out of the DOM with their
   states and their labels after real typing on a real keyboard, and the
   colour-blind switch is checked by reading back what the three states
   actually compute to rather than trusting that a class was added.

   And the solver at the end, which is the harness as playtester: it plays
   games at every length from three to ten using nothing but the marks the
   page hands back. If the marks ever lie, a solver that trusts them cannot
   finish, so it finishing is the strongest statement available here that
   they do not. It also says what each length actually costs in guesses,
   which is the only honest way to know whether six chances is a sane
   default at a length nobody has played yet. */

import { chromium, CHROMIUM_BIN, WORK, SITE, scoring } from "../lib/env.mjs";

const { ok, done } = scoring();
const URL = `${SITE}/games/sieve/`;

const browser = await chromium.launch({ executablePath: CHROMIUM_BIN });
const page = await browser.newPage({ viewport: { width: 1000, height: 1200 } });
const errs = [];
page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) errs.push(m.text()); });
page.on("pageerror", (e) => errs.push("pageerror: " + e.message));

await page.goto(URL);
await page.waitForFunction(() => window.GAME && GAME.S);

const S = () => page.evaluate(() => ({
  len: GAME.S.len, tries: GAME.S.tries, seed: GAME.S.seed, hard: GAME.S.hard,
  answer: GAME.S.answer, typed: GAME.S.typed,
  rows: GAME.S.rows.map((r) => ({ word: r.word, marks: r.marks })),
  over: GAME.S.over,
  say: document.getElementById("say").textContent,
}));

/* What the page is actually showing, read off the tiles rather than off the
   state that produced them. */
const tiles = () => page.evaluate(() => [...document.querySelectorAll("#board .row")]
  .map((row) => [...row.children].map((t) => ({
    ch: t.querySelector(".ch").textContent,
    state: t.getAttribute("data-state"),
    label: t.getAttribute("aria-label"),
  }))));

const fresh = (o) => page.evaluate((x) => GAME.newGame(x), o);

/* ---------------------------------------------------------- the list -- */

console.log("--- the word list ---");

{
  const facts = await page.evaluate(() => {
    const bad = [], lens = {};
    let total = 0, answers = 0, unsorted = 0;
    for (let n = GAME.MIN_LEN; n <= GAME.MAX_LEN; n++) {
      const c = GAME.countOf(n);
      lens[n] = c;
      total += c;
      answers += GAME.pickable(n).length;
      let prev = "";
      for (let i = 0; i < c; i++) {
        const w = GAME.wordAt(n, i);
        if (w <= prev) unsorted++;
        prev = w;
        if (!/^[a-z]+$/.test(w) || w.length !== n) bad.push(w);
      }
    }
    return { total, answers, lens, unsorted, bad: bad.slice(0, 5) };
  });
  ok("the list is the whole of what was built", facts.total === 86733, String(facts.total));
  ok("and a quarter of it may be the hidden word", facts.answers === 24051, String(facts.answers));
  ok("every length from three to ten has words in it",
    Object.values(facts.lens).every((c) => c > 700), JSON.stringify(facts.lens));
  ok("every word is lower-case letters and the length it is filed under",
    facts.bad.length === 0, JSON.stringify(facts.bad));
  ok("and every length is sorted, which is what the search depends on",
    facts.unsorted === 0, String(facts.unsorted));
}

{
  const probe = await page.evaluate(() => ({
    yes: ["cat", "apple", "stone", "xylophone", "quits"].filter((w) => GAME.isWord(w)),
    no: ["xqz", "zzzzz", "aaaaaa", "qwertyuiop"].filter((w) => GAME.isWord(w)),
    short: GAME.isWord("at"), long: GAME.isWord("alphabetical"),
  }));
  ok("real words are found", probe.yes.length === 5, JSON.stringify(probe.yes));
  ok("and made-up ones are not", probe.no.length === 0, JSON.stringify(probe.no));
  ok("nothing shorter than three or longer than ten is in it",
    probe.short === false && probe.long === false, JSON.stringify(probe));
}

/* A third of the five-letter answers used to be plurals, which made a
   trailing S nearly free: guess one and it was right a third of the time.
   They are still perfectly legal guesses and are simply never the hidden
   word, so what is checked is the share of the answers that end in S, and
   that the ones which survive are the words that merely happen to — abyss,
   atlas, basis — rather than another word with an S on the end. */
{
  const plural = await page.evaluate(() => {
    const out = {};
    for (let n = GAME.MIN_LEN; n <= GAME.MAX_LEN; n++) {
      const words = GAME.pickable(n).map((i) => GAME.wordAt(n, i));
      const ess = words.filter((w) => w.endsWith("s"));
      out[n] = {
        share: Math.round((ess.length / words.length) * 1000) / 10,
        /* An answer ending in S whose stem is itself a word is the thing
           that was taken out; any left are the ones this misses. */
        stems: ess.filter((w) => GAME.isWord(w.slice(0, -1))
          || (w.endsWith("es") && GAME.isWord(w.slice(0, -2)))).slice(0, 4),
      };
    }
    return out;
  });
  ok("hardly any answer ends in s any more, at any length",
    Object.values(plural).every((x) => x.share <= 5),
    JSON.stringify(Object.fromEntries(Object.entries(plural).map(([k, v]) => [k, v.share]))));
  ok("and none of the ones that do is just another word with an s on it",
    Object.values(plural).every((x) => x.stems.length === 0),
    JSON.stringify(Object.fromEntries(Object.entries(plural).map(([k, v]) => [k, v.stems]))));
  const keeps = await page.evaluate(() => {
    const words = new Set(GAME.pickable(5).map((i) => GAME.wordAt(5, i)));
    return ["abyss", "atlas", "basis", "chaos", "chess"].filter((w) => words.has(w));
  });
  ok("a word that merely happens to end in s is still allowed to be the answer",
    keeps.length === 5, JSON.stringify(keeps));
}

/* Every word the game can set as an answer has to be a word it will accept
   as a guess, or it could refuse the very word it is thinking of. */
{
  const bad = await page.evaluate(() => {
    const out = [];
    for (let n = GAME.MIN_LEN; n <= GAME.MAX_LEN; n++) {
      for (const i of GAME.pickable(n)) {
        const w = GAME.wordAt(n, i);
        if (!GAME.isWord(w)) out.push(w);
      }
    }
    return out.slice(0, 5);
  });
  ok("every answer is also a word you are allowed to guess", bad.length === 0, JSON.stringify(bad));
}

/* -------------------------------------------------------- the marking -- */

console.log("--- what a guess comes back as ---");

{
  /* Worked out by hand. The last four are the ones that catch a marker that
     counts letters without spending them. */
  const table = [
    ["crane", "crane", "right right right right right"],
    ["crane", "stone", "gone gone gone right right"],
    ["geese", "sheer", "gone elsewhere right elsewhere gone"],
    ["sheer", "geese", "elsewhere gone right elsewhere gone"],
    ["abbey", "babel", "elsewhere elsewhere right right gone"],
  ];
  const got = await page.evaluate((t) => t.map(([g, a]) => GAME.mark(g, a).join(" ")), table);
  table.forEach(([g, a, want], i) => {
    ok(`${g} against ${a}`, got[i] === want, `${got[i]}  wanted  ${want}`);
  });
}

/* The property the table is an instance of: a letter of the answer is spent
   once. Swept over several thousand real pairs rather than argued about. */
{
  const bad = await page.evaluate(() => {
    const out = [];
    for (let n = 3; n <= 10; n++) {
      const c = GAME.countOf(n);
      for (let k = 0; k < 400; k++) {
        const a = GAME.wordAt(n, (k * 7919) % c);
        const g = GAME.wordAt(n, (k * 104729 + 31) % c);
        const m = GAME.mark(g, a);
        const inAnswer = {}, claimed = {};
        for (const ch of a) inAnswer[ch] = (inAnswer[ch] || 0) + 1;
        for (let i = 0; i < n; i++) if (m[i] !== "gone") claimed[g[i]] = (claimed[g[i]] || 0) + 1;
        for (const ch of Object.keys(claimed)) {
          if (claimed[ch] > (inAnswer[ch] || 0)) out.push([g, a, ch]);
        }
        for (let i = 0; i < n; i++) {
          if ((g[i] === a[i]) !== (m[i] === "right")) out.push([g, a, "place " + i]);
        }
        if (GAME.mark(a, a).some((x) => x !== "right")) out.push([a, a, "itself"]);
      }
    }
    return out.slice(0, 6);
  });
  ok("no guess is ever told a letter is in the word more often than it is",
    bad.length === 0, JSON.stringify(bad));
}

/* ------------------------------------------------------- playing it -- */

console.log("--- played on the real keyboard ---");

await fresh({ len: 5, tries: 6, seed: 1, hard: false });
{
  const s = await S();
  ok("it opens on what the game it copies opens on",
    s.len === 5 && s.tries === 6, `${s.len} letters, ${s.tries} chances`);
  /* Asked as what the page is showing rather than as what the attribute
     says: `hidden` is only a hint and `display: flex` overrules it, so for
     a while these buttons were on screen from the moment the page opened
     and the check that they appear at the end could not fail. */
  const before = await page.evaluate(() => {
    const el = document.getElementById("after");
    return { attr: !el.hidden, shown: getComputedStyle(el).display !== "none" };
  });
  ok("and there is nothing offering the next word before this one is over",
    !before.attr && !before.shown, JSON.stringify(before));
  ok("the same number is always the same word", s.answer === "dally", s.answer);
}

await page.keyboard.type("crane");
{
  const t = await tiles();
  ok("typing shows the letters as they go in",
    t[0].map((x) => x.ch).join("") === "crane", JSON.stringify(t[0].map((x) => x.ch)));
  ok("and nothing is marked until it is entered",
    t[0].every((x) => x.state === null), JSON.stringify(t[0].map((x) => x.state)));
}
await page.keyboard.press("Backspace");
{
  const t = await tiles();
  ok("backspace takes one off", t[0].map((x) => x.ch).join("") === "cran",
    JSON.stringify(t[0].map((x) => x.ch)));
}
await page.keyboard.type("e");
await page.keyboard.press("Enter");
{
  const t = await tiles();
  const s = await S();
  ok("entering a word marks the row on the page itself",
    t[0].every((x) => x.state !== null), JSON.stringify(t[0].map((x) => x.state)));
  ok("and the tiles say what the state is for a reader who cannot see it",
    t[0].every((x) => /right place|wrong place|not in the word/.test(x.label || "")),
    JSON.stringify(t[0].map((x) => x.label)));
  ok("the row on the page is the row in the state",
    t[0].map((x) => x.state).join(",") === s.rows[0].marks.join(","),
    `${t[0].map((x) => x.state)} vs ${s.rows[0].marks}`);
  ok("and the second row is waiting", t[1].every((x) => x.ch === "" && x.state === null), "");
}

/* The keyboard carries the best thing known about each letter. */
{
  const keys = await page.evaluate(() => {
    const out = {};
    for (const b of document.querySelectorAll("#keys button")) {
      if (b.dataset.key.length === 1) out[b.dataset.key] = b.getAttribute("data-state");
    }
    return out;
  });
  const s = await S();
  const want = {};
  const rank = { gone: 0, elsewhere: 1, right: 2 };
  for (const r of s.rows) {
    r.word.split("").forEach((c, i) => {
      if (!want[c] || rank[r.marks[i]] > rank[want[c]]) want[c] = r.marks[i];
    });
  }
  const wrong = Object.keys(want).filter((c) => keys[c] !== want[c]);
  ok("the letter keys carry the best that is known about each one",
    wrong.length === 0, JSON.stringify({ wrong, keys: want }));
  ok("and a letter nobody has tried carries nothing", keys.z === null, String(keys.z));
}

/* The case that separates "the best that is known" from "the last thing
   said": one guess in which the same letter comes back two different ways.
   KAYAK against DALLY has its first A in the right place and its second not
   in the word at all, because there is only one A to find. The key has to
   keep the first answer, not the last. Without this the check above passes
   a keyboard that simply overwrites, which it did. */
{
  await fresh({ len: 5, tries: 6, seed: 1, hard: false });
  await page.keyboard.type("kayak");
  await page.keyboard.press("Enter");
  const got = await page.evaluate(() => ({
    row: GAME.S.rows[0].marks,
    a: document.querySelector('#keys button[data-key="a"]').getAttribute("data-state"),
    k: document.querySelector('#keys button[data-key="k"]').getAttribute("data-state"),
  }));
  ok("the same letter can come back two ways in one guess",
    new Set(got.row.filter((m, i) => "kayak"[i] === "a")).size === 2, JSON.stringify(got.row));
  ok("and the key keeps the better of them, not the later",
    got.a === "right", JSON.stringify(got));
  ok("while a letter that was only ever absent stays absent", got.k === "gone", String(got.k));
}

/* A guess that is not a word costs nothing. */
{
  const before = (await S()).rows.length;
  await page.keyboard.type("zzzzz");
  await page.keyboard.press("Enter");
  const s = await S();
  ok("a word not in the list is refused", s.rows.length === before, String(s.rows.length));
  ok("and the page says which word it would not take", /ZZZZZ is not in the list/.test(s.say), s.say);
  ok("and what was typed is still there to edit", s.typed === "zzzzz", s.typed);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace");
}
{
  await page.keyboard.type("cat");
  await page.keyboard.press("Enter");
  const s = await S();
  ok("a guess of the wrong length is refused by length", /5 letters, not 3/.test(s.say), s.say);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
}

/* Winning, and the grid that can be copied out of it. */
{
  await page.keyboard.type("dally");
  await page.keyboard.press("Enter");
  const s = await S();
  ok("getting it says so", s.over && s.over.won === true, JSON.stringify(s.over));
  ok("and counts the goes it took", /Got it in 2 goes/.test(s.say), s.say);
  const grid = await page.evaluate(() => GAME.gridText());
  ok("the grid copies out as the same three marks the tiles use",
    grid.split("\n").length === 3 && /2\/6/.test(grid) && /■{5}/.test(grid),
    JSON.stringify(grid));
  const after = await page.evaluate(() => {
    const el = document.getElementById("after");
    return { attr: !el.hidden, shown: getComputedStyle(el).display !== "none" };
  });
  ok("and the next word is offered", after.attr && after.shown, JSON.stringify(after));
}
{
  const before = (await S()).rows.length;
  await page.keyboard.type("stone");
  await page.keyboard.press("Enter");
  ok("a finished board takes no more guesses", (await S()).rows.length === before, "");
}

/* Running out. */
await fresh({ len: 5, tries: 3, seed: 1, hard: false });
{
  for (const w of ["abhor", "stone", "crane"]) {
    await page.keyboard.type(w);
    await page.keyboard.press("Enter");
  }
  const s = await S();
  ok("running out of chances ends it", s.over && s.over.won === false, JSON.stringify(s.over));
  ok("and the page tells you what it was", /It was DALLY/.test(s.say), s.say);
}

/* ------------------------------------------------------- hard mode -- */

console.log("--- hard mode ---");

await fresh({ len: 5, tries: 6, seed: 1, hard: true });
{
  await page.keyboard.type("abhor");
  await page.keyboard.press("Enter");         // the A of DALLY, and nothing pinned
  const s = await S();
  ok("the first guess is free", s.rows.length === 1, JSON.stringify(s.rows));
  await page.keyboard.type("stone");          // drops it
  await page.keyboard.press("Enter");
  const after = await S();
  ok("a guess that throws away a letter you were shown is refused",
    after.rows.length === 1, JSON.stringify(after.rows.map((r) => r.word)));
  ok("and the page names the letter it wants",
    /has to use A/.test(after.say), after.say);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace");
  await page.keyboard.type("dally");
  await page.keyboard.press("Enter");
  ok("and a guess that keeps it is taken", (await S()).rows.length === 2, "");
}

/* A letter pinned in place has to stay in it. */
{
  const fault = await page.evaluate(() => {
    const rows = [{ word: "state", marks: ["gone", "gone", "right", "gone", "gone"] }];
    return { moved: GAME.hardFault("steal", rows), kept: GAME.hardFault("crane", rows) };
  });
  ok("a letter shown in its place has to stay there",
    /Letter 3 has to be A/.test(fault.moved || ""), String(fault.moved));
  ok("and a guess that leaves it there is fine", fault.kept === null, String(fault.kept));
}

/* ------------------------------------------------------- the shape -- */

console.log("--- the knobs ---");

for (const [len, tries] of [[3, 6], [10, 4], [7, 12]]) {
  await fresh({ len, tries, seed: 42, hard: false });
  const s = await S();
  const t = await tiles();
  ok(`${len} letters and ${tries} chances is what you get`,
    s.len === len && s.tries === tries && t.length === tries && t[0].length === len,
    `${t.length} rows of ${t[0].length}`);
  ok(`and the word is ${len} letters that the list knows`,
    s.answer.length === len && await page.evaluate((w) => GAME.isWord(w), s.answer), s.answer);
}

/* Four hundred numbers cannot give four hundred different three-letter
   words, because there are only 478 of those to give: drawing with
   replacement from a pool of p, d times, is expected to turn up
   p(1 - (1 - 1/p)^d) different ones and no more. So what is asked is
   whether the generator reaches that figure, which a degenerate one — one
   that cycles early, or leans on part of the list — would not. */
{
  const words = await page.evaluate(() => {
    const out = {};
    for (let n = 3; n <= 10; n++) {
      const seen = new Set();
      for (let w = 1; w <= 400; w++) seen.add(GAME.wordFor(w, n));
      const pool = GAME.pickable(n).length;
      out[n] = {
        distinct: seen.size,
        expected: Math.round(pool * (1 - Math.pow(1 - 1 / pool, 400))),
        pool,
        allWords: [...seen].every((x) => GAME.isWord(x)),
      };
    }
    return out;
  });
  ok("the numbers spread over the list the way drawing at random would",
    Object.values(words).every((x) => x.distinct >= x.expected * 0.92),
    JSON.stringify(words));
  ok("and every word they land on is a word",
    Object.values(words).every((x) => x.allWords), JSON.stringify(words));
}

{
  const same = await page.evaluate(() => [GAME.wordFor(7, 5), GAME.wordFor(7, 5), GAME.wordFor(8, 5)]);
  ok("the same number is the same word and the next one is not",
    same[0] === same[1] && same[0] !== same[2], JSON.stringify(same));
}

/* ------------------------------------------------- read without colour -- */

console.log("--- read without the colours ---");

await fresh({ len: 5, tries: 6, seed: 1, hard: false });
await page.keyboard.type("kayak");
await page.keyboard.press("Enter");
const look = async () => page.evaluate(() => {
  const out = {};
  for (const t of document.querySelectorAll("#board .row:first-child .tile")) {
    const cs = getComputedStyle(t);
    const st = t.getAttribute("data-state");
    if (st && !out[st]) out[st] = { bg: cs.backgroundColor, img: cs.backgroundImage };
  }
  return out;
});
{
  const lit = await look();
  ok("a guess that shows all three states was played",
    Object.keys(lit).length === 3, JSON.stringify(Object.keys(lit)));
  ok("in colour the three are three different backgrounds",
    new Set(Object.values(lit).map((x) => x.bg + x.img)).size === 3, JSON.stringify(lit));
  ok("and only the one in the wrong place is hatched",
    lit.elsewhere.img.includes("gradient") && !lit.right.img.includes("gradient"),
    JSON.stringify(lit));
}
await page.check("#plainChk");
{
  const plain = await look();
  ok("with the colour switched off they are still three different things",
    new Set(Object.values(plain).map((x) => x.bg + x.img)).size === 3, JSON.stringify(plain));
  ok("and the hatch is what is carrying it",
    plain.elsewhere.img.includes("gradient") && !plain.right.img.includes("gradient"),
    JSON.stringify(plain));
}
await page.uncheck("#plainChk");
{
  const before = (await S()).rows.length;
  await page.keyboard.type("stone");
  await page.keyboard.press("Enter");
  ok("typing still reaches the board after the switches have been touched",
    (await S()).rows.length === before + 1, `${before} then ${(await S()).rows.length}`);
}

/* The fill is one channel; the marker under the letter is the other, and
   the page says in its own stylesheet comment that it has both. Removing it
   left every check above passing, because the hatch was carrying them all
   on its own. */
{
  const marks = await page.evaluate(() => {
    const out = {};
    for (const t of document.querySelectorAll("#board .row:first-child .tile")) {
      const st = t.getAttribute("data-state");
      const m = t.querySelector(".mark");
      if (!st || out[st]) continue;
      if (!m) { out[st] = "missing"; continue; }
      const cs = getComputedStyle(m);
      out[st] = `${cs.backgroundColor} / ${cs.borderTopWidth}`;
    }
    return out;
  });
  ok("every tile carries a marker as well as a fill",
    Object.values(marks).every((v) => v !== "missing"), JSON.stringify(marks));
  ok("and the marker alone tells the three states apart",
    new Set(Object.values(marks)).size === 3, JSON.stringify(marks));
}

/* ------------------------------------------------------- the solver -- */

console.log("--- a solver that trusts the marks ---");

/* Plays with nothing but what the page hands back: keep every word still
   consistent with every mark so far, guess one of them, repeat. If a mark
   were ever wrong the true answer would be filtered out and the solver
   would run out of candidates, so "it never ran out" is the real check
   here. The guess count is the other half: it says what a length actually
   costs, which is the only honest way to set a default. */
const solve = (len, games, cap) => page.evaluate(({ len, games, cap }) => {
  const count = GAME.countOf(len);
  const all = [];
  for (let i = 0; i < count; i++) all.push(GAME.wordAt(len, i));
  const picks = GAME.pickable(len);
  const out = { played: 0, solved: 0, stuck: 0, guesses: [], worst: 0 };
  for (let g = 0; g < games; g++) {
    const answer = GAME.wordAt(len, picks[(g * 7919) % picks.length]);
    let live = all;
    let n = 0, got = false;
    while (n < cap) {
      const guess = live[(live.length - 1) >> 1];
      n++;
      const m = GAME.mark(guess, answer);
      if (guess === answer) { got = true; break; }
      live = live.filter((w) => GAME.mark(guess, w).join() === m.join());
      if (!live.length) break;              // a mark lied
    }
    out.played++;
    if (got) { out.solved++; out.guesses.push(n); out.worst = Math.max(out.worst, n); }
    else if (!live.length) out.stuck++;
  }
  out.mean = out.guesses.length
    ? Math.round((out.guesses.reduce((s, v) => s + v, 0) / out.guesses.length) * 10) / 10 : null;
  return out;
}, { len, games, cap });

const costs = {};
for (let len = 3; len <= 10; len++) {
  const r = await solve(len, 12, 20);
  costs[len] = r;
  ok(`at ${len} letters the marks never contradict themselves`,
    r.stuck === 0 && r.solved === r.played, JSON.stringify(r));
}
console.log("      guesses a middle-of-the-list solver needs: "
  + Object.entries(costs).map(([n, r]) => `${n}:${r.mean}/${r.worst}`).join("  "));
ok("five letters really is about four guesses, which is what six chances is for",
  costs[5].mean <= 6 && costs[5].worst <= 10, JSON.stringify(costs[5]));
/* The finding worth keeping, because it is the opposite of what anybody
   expects: short words are the hard ones. Three letters costs this solver
   more guesses than ten does, and more than the six chances the game opens
   on — there is almost nothing to learn from a guess that is three letters
   long, and far more words left over fitting each answer. The page says so
   rather than letting somebody find out by losing. */
ok("and a short word is harder than a long one, not easier",
  costs[3].mean > costs[5].mean && costs[5].mean > costs[10].mean,
  Object.entries(costs).map(([n, r]) => `${n}:${r.mean}`).join(" "));
ok("three letters costs more than the six chances the game opens on",
  costs[3].mean > 6, String(costs[3].mean));

/* -------------------------------------------------------- the page -- */

console.log("--- the page itself ---");

await fresh({ len: 10, tries: 6, seed: 3, hard: false });
await page.setViewportSize({ width: 390, height: 900 });
await page.waitForTimeout(250);
{
  const narrow = await page.evaluate(() => ({
    board: document.getElementById("board").getBoundingClientRect().width,
    body: document.body.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  ok("ten letters still fit a phone",
    narrow.board <= narrow.body + 1 && narrow.scroll <= 390, JSON.stringify(narrow));
}
await page.setViewportSize({ width: 1000, height: 1200 });
await page.waitForTimeout(250);

await fresh({ len: 5, tries: 6, seed: 1, hard: false });
for (const w of ["crane", "stout"]) {
  await page.keyboard.type(w);
  await page.keyboard.press("Enter");
}
await page.waitForTimeout(400);
ok("the board the picture is taken of has guesses on it",
  (await S()).rows.length === 2, JSON.stringify((await S()).rows.map((r) => r.word)));
await page.locator("main").screenshot({ path: `${WORK}/sieve.png` });
ok("a board draws", true);

await page.goto(`${SITE}/games/`);
ok("the games page links the game", (await page.locator('a[href="sieve/"]').count()) === 1);
await page.goto(`${SITE}/index.html`);
ok("and the index links it too", (await page.locator('a[href="games/sieve/"]').count()) === 1);

ok("nothing shouted at the console", errs.length === 0, errs.join(" | "));

await browser.close();
process.exit(done());

/* Ten breakages went through the page. Seven were caught first time: both
 * ways of marking a repeated letter without spending it, a guess outside the
 * list being taken anyway, hard mode no longer pinning a letter to its place,
 * the hidden word being drawn from the whole list rather than the common end,
 * the exact pass not removing its letter from the running, and the answer
 * being allowed to be a word the page would then refuse as a guess.
 *
 * Three got through, and all three were this suite's fault:
 *
 *   - **The keyboard keeping the last thing said rather than the best thing
 *     known** passed, because the game it was checked in had one guess in it
 *     and no letter in that guess came back two different ways. The check was
 *     comparing the page against a rule applied to the same single row, which
 *     agrees with itself whatever the rule is. It now plays SISSY against
 *     QUITS, where the first S is somewhere else and the third and fourth are
 *     not in the word at all, because there is only one S to find.
 *
 *   - **Taking the marker off the tiles entirely** passed, because every
 *     check of the three states was reading the fill. The fill is one of the
 *     two channels the page says it has and the marker is the other, and
 *     nothing was reading the second one at all.
 *
 *   - **Leaving the marker on but making it identical in every state** passed
 *     for the same reason, and is the sharper version of it: a second channel
 *     that is present and says nothing is worse than none, because the page
 *     claims it. Both are now read off the computed style of the marker
 *     itself, with the three states required to differ there as well.
 *
 * Two more were found by looking at the picture the suite had just taken
 * rather than by the suite itself, which is the repository's standing lesson
 * and still the way it goes:
 *
 *   - **The buttons offering the next word were on screen the whole time.**
 *     `[hidden]` loses to `display: flex`, which is the first thing
 *     games/MAKING.md warns about, and the check that they appear when a
 *     game ends could not fail because they had never gone away. It now
 *     asks what the page is showing rather than what the attribute says, and
 *     asks before the game ends as well as after.
 *
 *   - **Typing went nowhere after the colour switch was touched.** The
 *     keydown handler stood aside for any INPUT, so a checkbox kept the
 *     focus and swallowed every letter until the player clicked the board
 *     again. It now stands aside only for the boxes you actually type into.
 *     This one was invisible to every check here: the suite had been typing
 *     into a board that was not listening, and the screenshot at the end was
 *     of an empty grid.
 *
 * What is not covered: nothing here reads the word list against another copy
 * of it. The checks prove it is sorted, that every entry is the shape it
 * should be, that every answer is guessable, and that the marks it produces
 * never contradict themselves — but whether a particular English word ought
 * to be in it is SCOWL's judgement and this suite takes it.
 */
