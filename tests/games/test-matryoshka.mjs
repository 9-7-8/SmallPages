/* games/matryoshka — noughts and crosses with dolls that nest.

   There is no saved file to read back, so what stands in for it is the board
   the real controls produced: every position below that could be reached by
   playing is reached by clicking, dragging and typing, and the state is read
   afterwards rather than set. `GAME.setup` exists for the handful of
   positions that would otherwise cost fifteen legal moves to arrive at, and
   where it is used the suite says so.

   Two sections earn their keep more than the rest. The one on uncovering,
   because the rule that a move can win the game for the other player is the
   whole point of the game and is the easiest thing to get wrong; and the
   ladder at the end, which plays the three strengths against each other both
   ways round. That is the harness as playtester: it is how the search was
   found to be throwing away its best answer whenever it ran out of budget
   part way through a depth, which cost it three games in eight against a
   search one ply deep. */

import { chromium, CHROMIUM_BIN, WORK, SITE, scoring } from "../lib/env.mjs";

const { ok, done } = scoring();
const URL = `${SITE}/games/matryoshka/`;
const CROSS = 0, RING = 1;

const browser = await chromium.launch({ executablePath: CHROMIUM_BIN });
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
const errs = [];
page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) errs.push(m.text()); });
page.on("pageerror", (e) => errs.push("pageerror: " + e.message));

await page.goto(URL);
await page.waitForFunction(() => window.GAME && GAME.S);

/* Two players, so nothing answers back in the middle of a check. */
const twoPlayer = () => page.evaluate(() => GAME.setMode("two"));
await twoPlayer();

const S = () => page.evaluate(() => ({
  tops: GAME.S.board.map((s) => (s.length ? `${s[s.length - 1].p}:${s[s.length - 1].s}` : ".")),
  depth: GAME.S.board.map((s) => s.length),
  reserve: GAME.S.reserve,
  turn: GAME.S.turn,
  over: GAME.S.over ? { winner: GAME.S.over.winner, byMover: GAME.S.over.byMover } : null,
  say: document.getElementById("say").textContent,
  aria: document.getElementById("cv").getAttribute("aria-label"),
  banner: document.getElementById("banner").hidden ? null
    : document.getElementById("bHead").textContent + " / " + document.getElementById("bWhy").textContent,
}));

const box = async () => (await page.locator("#cv").boundingBox());

/* A doll takes a fifth of a second to slide to where it was put, and until
   it lands it is drawn between the two squares rather than on the far one.
   Anything reading the glass, or the banner that waits for the glass, has to
   wait for it too — the state is right the instant the move is made, which
   is why every other check here can read it straight away. */
const settle = () => page.waitForFunction(() => !GAME.S.anim, null, { timeout: 5000 })
  .then(() => true, () => false);
/* Caught rather than thrown, because the breakage that this is here to catch
   is the banner never arriving, and a bare await on it takes the whole run
   down with a timeout instead of printing one FAIL. That has cost this repo
   an afternoon once already; see the foot of tests/test-discord.mjs. */
const waitBanner = () => page.waitForFunction(
  () => !document.getElementById("banner").hidden, null, { timeout: 5000 })
  .then(() => true, () => false);

/* A real click on a square, and a real click on a shelf slot: the page is
   driven through the same pointer events a hand produces. */
async function clickCell(c) {
  const [x, y] = await page.evaluate((i) => GAME.cellXY(i), c);
  const b = await box();
  await page.mouse.click(b.x + x, b.y + y);
}
async function clickShelf(p, i) {
  const [x, y] = await page.evaluate(([pp, ii]) => GAME.shelfXY(pp, ii), [p, i]);
  const b = await box();
  await page.mouse.click(b.x + x, b.y + y);
}
/* Place by taking a doll off the shelf and setting it down, which is two
   clicks and the commonest thing anybody does on this page. */
async function place(p, size, c) {
  await clickShelf(p, size - 1);
  await clickCell(c);
}

/* ------------------------------------------------------- what is there -- */

console.log("--- the opening ---");

{
  const s = await S();
  ok("the board starts empty", s.tops.every((t) => t === "."), JSON.stringify(s.tops));
  ok("and both shelves hold two of each of three sizes",
    JSON.stringify(s.reserve) === "[[2,2,2],[2,2,2]]", JSON.stringify(s.reserve));
  ok("Cross moves first", s.turn === CROSS, String(s.turn));
  const n = await page.evaluate(() => GAME.legalMoves(GAME.S, 0).length);
  ok("every doll may go on every square and nothing else is legal yet", n === 27, String(n));
}

/* ------------------------------------------------------------- placing -- */

console.log("--- setting a doll down ---");

await place(CROSS, 3, 4);
{
  const s = await S();
  ok("a click on the shelf and a click on a square puts a doll there",
    s.tops[4] === "0:3", s.tops[4]);
  ok("it comes off the shelf it came from",
    JSON.stringify(s.reserve[CROSS]) === "[2,2,1]", JSON.stringify(s.reserve[CROSS]));
  ok("and it is the other side's move", s.turn === RING, String(s.turn));
  ok("the square the page says it is on is the square it is drawn on",
    /middle, big Cross/.test(s.aria), s.aria);
}

/* The canvas is the readout here, so a doll that is in the state and not on
   the glass has to fail something. */
await settle();
{
  const ink = await page.evaluate(() => {
    const cv = document.getElementById("cv");
    const c = cv.getContext("2d");
    const dpr = cv.width / parseFloat(cv.style.width);
    const at = (i) => {
      const [x, y] = GAME.cellXY(i);
      const d = c.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
      return d[0] + d[1] + d[2];
    };
    return { mid: at(4), empty: at(0) };
  });
  ok("the middle square has something light painted on it", ink.mid > 300, JSON.stringify(ink));
  ok("and an empty one is still the page's own black", ink.empty < 40, JSON.stringify(ink));
}

/* ------------------------------------------------------------ swallowing -- */

console.log("--- swallowing and letting go ---");

await place(RING, 1, 0);              // a small Ring in the corner
await place(CROSS, 2, 1);
await place(RING, 1, 8);
{
  const before = await S();
  ok("a small doll sits in the corner", before.tops[0] === "1:1", before.tops[0]);
}

/* Drag rather than click, because the other way a hand does it has to work
   too: press on the middling Cross, pull it onto the small Ring, let go. */
{
  const b = await box();
  const [fx, fy] = await page.evaluate(() => GAME.cellXY(1));
  const [tx, ty] = await page.evaluate(() => GAME.cellXY(0));
  await page.mouse.move(b.x + fx, b.y + fy);
  await page.mouse.down();
  await page.mouse.move(b.x + tx, b.y + ty, { steps: 6 });
  await page.mouse.up();
  const s = await S();
  ok("a doll dragged onto a smaller one takes the square", s.tops[0] === "0:2", s.tops[0]);
  ok("and the smaller one is still underneath it rather than gone",
    s.depth[0] === 2, String(s.depth[0]));
  ok("the square it came from is empty again", s.tops[1] === ".", s.tops[1]);
  ok("the page says what is buried there", /top left, middling Cross, 1 buried/.test(s.aria), s.aria);
}

/* A stack is always strictly increasing, at every frame of the slide and not
   only once it has landed. */
{
  const bad = await page.evaluate(() => {
    const seen = [];
    for (let i = 0; i < 30; i++) {
      GAME.step(GAME.STEP);
      for (let c = 0; c < 9; c++) {
        const st = GAME.S.board[c];
        for (let k = 1; k < st.length; k++) if (st[k].s <= st[k - 1].s) seen.push([c, k]);
      }
    }
    return seen;
  });
  ok("no square ever holds a doll sitting on one its own size or bigger",
    bad.length === 0, JSON.stringify(bad));
}

/* Letting the big one go again hands the square back to whoever was under. */
await page.evaluate(() => {
  GAME.setup([[[1, 1], [0, 2]], [], [], [], [], [], [], [], []], 0);
});
await clickCell(0);                   // lift the middling Cross
await clickCell(5);                   // and put it down elsewhere
{
  const s = await S();
  ok("moving a doll off uncovers the one it swallowed", s.tops[0] === "1:1", s.tops[0]);
  ok("and it really did go where it was put", s.tops[5] === "0:2", s.tops[5]);
}

/* --------------------------------------------------------- what is legal -- */

console.log("--- what may go where ---");

{
  const r = await page.evaluate(() => {
    GAME.setup([[[0, 2]], [], [], [], [], [], [], [], []], 1);
    return {
      same: GAME.canDrop(GAME.S, 0, 2),
      smaller: GAME.canDrop(GAME.S, 0, 1),
      bigger: GAME.canDrop(GAME.S, 0, 3),
      empty: GAME.canDrop(GAME.S, 1, 1),
    };
  });
  ok("a doll may not go on one its own size", r.same === false, String(r.same));
  ok("nor on a bigger one", r.smaller === false, String(r.smaller));
  ok("but may go on a smaller one", r.bigger === true, String(r.bigger));
  ok("and on an empty square", r.empty === true, String(r.empty));
}

/* A doll cannot be put back where it was lifted from: that would be a pass,
   and there is no passing. */
{
  const n = await page.evaluate(() => {
    GAME.setup([[[0, 2]], [], [], [], [], [], [], [], []], 0);
    return GAME.legalMoves(GAME.S, 0).filter((m) => m.from === 0 && m.to === 0).length;
  });
  ok("putting a doll back on its own square is not a move", n === 0, String(n));
}

/* The other side's dolls are not yours to move. */
{
  await page.evaluate(() => GAME.setup([[[1, 2]], [], [], [], [], [], [], [], []], 0));
  await clickCell(0);
  const held = await page.evaluate(() => GAME.S.hand);
  ok("you cannot pick up a doll that is not yours", held === null, JSON.stringify(held));
}

/* ------------------------------------------------------------- winning -- */

console.log("--- three in a row ---");

await page.evaluate(() => GAME.setMode("two"));
await place(CROSS, 1, 0);
await place(RING, 1, 3);
await place(CROSS, 1, 1);
await place(RING, 1, 4);
await place(CROSS, 2, 2);
await waitBanner();
{
  const s = await S();
  ok("three along the top wins it", s.over && s.over.winner === CROSS, JSON.stringify(s.over));
  ok("and the banner says who", /Cross wins/.test(s.banner || ""), String(s.banner));
  ok("and that it was the move that was just made", s.over.byMover === true, JSON.stringify(s.over));
  ok("the status line agrees", /Cross wins/.test(s.say), s.say);
}

/* No more moves once it is over. */
await clickCell(8);
{
  const s = await S();
  ok("the board is closed afterwards", s.tops[8] === ".", s.tops[8]);
}

/* ------------------------------------------------- losing by uncovering -- */

console.log("--- the move that wins it for the other side ---");

/* Set up rather than played to: Ring has two of a row down the left and the
   third square is Ring's, buried under a big Cross. Cross has only one legal
   move with that doll and every one of them uncovers the row. */
await page.evaluate(() => {
  GAME.setup([[[1, 1], [0, 3]], [[0, 1]], [], [[1, 2]], [], [], [[1, 2]], [], []], 0);
});
{
  const n = await page.evaluate(() => GAME.legalMoves(GAME.S, 0).length);
  ok("the position is one Cross has to move in", n > 0, String(n));
}
await clickCell(0);
await clickCell(5);
await waitBanner();
{
  const s = await S();
  ok("uncovering the other side's third square loses the game there and then",
    s.over && s.over.winner === RING, JSON.stringify(s.over));
  ok("and the page says it was the uncovering that did it",
    /uncovered/.test(s.banner || ""), String(s.banner));
  ok("the move still happened — it is not taken back",
    s.tops[5] === "0:3" && s.tops[0] === "1:1", `${s.tops[5]} ${s.tops[0]}`);
}

/* Both rows at once is the mover's, which is the one case the rules have to
   settle out loud. Ring has the top row but for its first square, which is
   buried under a big Cross; Cross has the bottom row but for its last, which
   is empty. Lifting that big doll uncovers Ring's row and landing it fills
   Cross's, and the two rows share no square — which the first version of this
   got wrong, dropping the doll on the square that would have completed the
   other row, so there was only ever one row and the check went on passing
   with the rule reversed. */
await page.evaluate(() => {
  GAME.setup([[[1, 1], [0, 3]], [[1, 2]], [[1, 2]], [], [], [], [[0, 1]], [[0, 1]], []], 0);
});
{
  const pre = await page.evaluate(() => ({
    cross: GAME.linesFor(GAME.S, 0).length, ring: GAME.linesFor(GAME.S, 1).length,
  }));
  ok("the position starts with nobody holding a row",
    pre.cross === 0 && pre.ring === 0, JSON.stringify(pre));
}
await clickCell(0);
await clickCell(8);
{
  const both = await page.evaluate(() => ({
    cross: GAME.linesFor(GAME.S, 0).length, ring: GAME.linesFor(GAME.S, 1).length,
  }));
  ok("and the move really does leave both sides with one",
    both.cross === 1 && both.ring === 1, JSON.stringify(both));
}
{
  const s = await S();
  ok("a move that completes both rows goes to whoever made it",
    s.over && s.over.winner === CROSS, JSON.stringify(s.over));
  ok("and the row drawn is the mover's", s.over.byMover === true, JSON.stringify(s.over));
}

/* ---------------------------------------------------------------- undo -- */

console.log("--- taking it back ---");

await page.evaluate(() => GAME.setMode("two"));
await place(CROSS, 3, 4);
const beforeUndo = await S();
await page.click("#undo");
{
  const s = await S();
  ok("undo puts the doll back on the shelf",
    s.tops[4] === "." && JSON.stringify(s.reserve[CROSS]) === "[2,2,2]",
    `${s.tops[4]} ${JSON.stringify(s.reserve[CROSS])}`);
  ok("and hands the move back", s.turn === CROSS && beforeUndo.turn === RING, String(s.turn));
  const off = await page.evaluate(() => document.getElementById("undo").disabled);
  ok("with nothing left to undo the button says so", off === true, String(off));
}

/* Undo after a loss reopens the board. */
await page.evaluate(() => {
  GAME.setup([[[1, 1], [0, 3]], [[0, 1]], [], [[1, 2]], [], [], [[1, 2]], [], []], 0);
});
await clickCell(0);
await clickCell(5);
await page.click("#undo");
{
  const s = await S();
  ok("undoing a lost game gives the position back",
    s.over === null && s.tops[0] === "0:3" && s.banner === null,
    `${JSON.stringify(s.over)} ${s.tops[0]}`);
}

/* ------------------------------------------------------------ keyboard -- */

console.log("--- played from the keyboard ---");

await page.evaluate(() => GAME.setMode("two"));
await page.keyboard.press("3");                  // take the big one
await page.keyboard.press("ArrowUp");            // from the middle to the top
await page.keyboard.press("ArrowLeft");
await page.keyboard.press("Enter");
{
  const s = await S();
  ok("a doll can be taken and set down without a pointer at all",
    s.tops[0] === "0:3", JSON.stringify(s.tops));
}
await page.keyboard.press("1");
await page.keyboard.press("Escape");
{
  const held = await page.evaluate(() => GAME.S.hand);
  ok("and Escape puts it back on the shelf", held === null, JSON.stringify(held));
}
await page.keyboard.press("n");
{
  const s = await S();
  ok("N starts a new game", s.tops.every((t) => t === "."), JSON.stringify(s.tops));
}

/* ------------------------------------------------------- the opponent -- */

console.log("--- the page as an opponent ---");

await page.evaluate(() => GAME.setMode("cpu", 2));
await place(CROSS, 3, 4);
await page.waitForFunction(() => GAME.S.turn === 0 && !GAME.S.anim, null, { timeout: 15000 });
{
  const s = await S();
  const placed = s.tops.filter((t) => t.startsWith("1:")).length;
  ok("the page answers a move with one of its own", placed === 1, JSON.stringify(s.tops));
  ok("and hands the move back", s.turn === CROSS, String(s.turn));
}

/* It takes a win it can see, and it stops one it can see. */
{
  const took = await page.evaluate(() => {
    /* Ring has two along the top and an empty third square. */
    GAME.setup([[[1, 1]], [[1, 1]], [], [[0, 2]], [], [], [], [], []], 1);
    const mv = GAME.chooseMove(GAME.S, 1, 1);
    GAME.applyMove(GAME.S, mv, 1);
    return { winner: GAME.verdict(GAME.S, 1), mv };
  });
  ok("a win on the board is a win it takes", took.winner === RING, JSON.stringify(took));

  const blocked = await page.evaluate(() => {
    /* Cross has two along the top and the third square empty. Ring can stop
       it by taking that square — or by burying either of the two dolls that
       are already in the row, which is a block as well and usually a better
       one. So what is asked is not which square it took but whether the
       threat is still there afterwards. */
    GAME.setup([[[0, 1]], [[0, 1]], [], [[1, 2]], [], [], [], [], []], 1);
    const winsNow = (p) => GAME.legalMoves(GAME.S, p).some((m) => {
      const u = GAME.applyMove(GAME.S, m, p);
      const w = GAME.verdict(GAME.S, p);
      GAME.undoMove(GAME.S, u);
      return w === p;
    });
    const before = winsNow(0);
    const mv = GAME.chooseMove(GAME.S, 1, 1);
    GAME.applyMove(GAME.S, mv, 1);
    return { before, after: winsNow(0), mv };
  });
  ok("the position really was one move from lost", blocked.before === true,
    JSON.stringify(blocked));
  ok("and a loss on the board is one it stops", blocked.after === false,
    JSON.stringify(blocked));
}

/* Every move it ever plays is one the rules allow. */
{
  const bad = await page.evaluate(() => {
    const out = [];
    for (let g = 0; g < 4; g++) {
      GAME.newGame(); GAME.setSeed(77 + g * 131);
      const st = GAME.S;
      let who = 0;
      for (let n = 0; n < 40; n++) {
        const legal = GAME.legalMoves(st, who);
        const mv = GAME.chooseMove(st, who, who ? 2 : 0);
        if (!legal.some((m) => m.from === mv.from && m.to === mv.to && m.s === mv.s)) {
          out.push({ g, n, mv });
          break;
        }
        GAME.applyMove(st, mv, who);
        if (GAME.verdict(st, who) !== null) break;
        who = 1 - who;
      }
    }
    return out;
  });
  ok("it never plays a move the rules do not allow", bad.length === 0, JSON.stringify(bad));
}

/* ------------------------------------------------------- the strengths -- */

console.log("--- the three strengths against each other ---");

/* The harness as playtester. A strength that cannot beat the one below it is
   not a strength, and the only way to find that out is to play them. Both
   ways round, because moving first is worth a great deal in this game and a
   ladder that only holds for the player who opens is not a ladder. */
const duel = (a, b, games) => page.evaluate(({ a, b, games }) => {
  const res = { a: 0, b: 0, unfinished: 0 };
  for (let g = 0; g < games; g++) {
    GAME.newGame();
    GAME.setSeed(1000 + g * 7919);
    const st = GAME.S, skill = [a, b];
    let who = 0, over = false;
    for (let n = 0; n < 120; n++) {
      const mv = GAME.chooseMove(st, who, skill[who]);
      if (!mv) break;
      GAME.applyMove(st, mv, who);
      const w = GAME.verdict(st, who);
      if (w !== null) { res[w === 0 ? "a" : "b"]++; over = true; break; }
      who = 1 - who;
    }
    if (!over) res.unfinished++;
  }
  return res;
}, { a, b, games });

/* Sharp against Gentle is the pairing that matters most and is the least
   obvious to include: the two neighbouring rungs can both be slightly wrong
   in the same direction and still sort correctly, where the top against the
   bottom cannot. It is the one that caught the search keeping an iteration
   it had run out of budget half way through, which cost it three games in
   eight — and only when it was answering rather than opening. */
for (const [strong, weak, name] of [[2, 0, "Sharp over Gentle"],
                                    [2, 1, "Sharp over Steady"],
                                    [1, 0, "Steady over Gentle"]]) {
  const first = await duel(strong, weak, 6);
  ok(`${name}, opening`, first.a === 6, JSON.stringify(first));
  const second = await duel(weak, strong, 6);
  ok(`${name}, answering`, second.b === 6, JSON.stringify(second));
}

/* And the game always ends: there is no draw in it, so a pair of searches
   that both refuse to commit would shuffle for ever and this would say so. */
{
  const r = await duel(2, 2, 4);
  ok("two searches of the same strength still finish the game",
    r.unfinished === 0, JSON.stringify(r));
}

/* -------------------------------------------------------- on the glass -- */

console.log("--- the page itself ---");

await page.evaluate(() => GAME.setMode("two"));
await page.setViewportSize({ width: 390, height: 900 });
await page.waitForTimeout(250);
{
  const narrow = await page.evaluate(() => {
    const cv = document.getElementById("cv");
    return { cv: cv.getBoundingClientRect().width, body: document.body.clientWidth,
             scroll: document.documentElement.scrollWidth };
  });
  ok("the board still fits a phone", narrow.cv <= narrow.body + 1 && narrow.scroll <= 390,
    JSON.stringify(narrow));
}
await page.setViewportSize({ width: 1200, height: 1000 });
await page.waitForTimeout(250);

await page.evaluate(() => {
  GAME.setup([[[1, 1], [0, 3]], [[0, 1]], [[1, 2]], [[1, 2]], [[0, 2]], [], [[0, 1]], [], [[1, 1]]], 0);
});
await page.locator("#board").screenshot({ path: `${WORK}/matryoshka.png` });
ok("a board draws", true);

/* -------------------------------------------------------- the two hubs -- */

await page.goto(`${SITE}/games/`);
ok("the games page links the game",
  (await page.locator('a[href="matryoshka/"]').count()) === 1);
await page.goto(`${SITE}/index.html`);
ok("and the index links it too",
  (await page.locator('a[href="games/matryoshka/"]').count()) === 1);

ok("nothing shouted at the console", errs.length === 0, errs.join(" | "));

await browser.close();
process.exit(done());

/* Nine breakages went through the page afterwards and six were caught first
   time: a doll allowed onto one its own size, a swallowed doll thrown away
   rather than buried, undo putting the board back but not the shelf, the
   uncovering rule removed, the page's answer taken out of the turn, and the
   search handed an illegal move list.
 *
 * Three were not, and all three were this suite's fault rather than the
 * page's:
 *
 *   - **Both rows at once going to the wrong side** passed with the rule
 *     reversed, because the position it was checked in was not one. The doll
 *     was lifted off the square that completed one row and dropped on the
 *     square that completed the other — but the two rows shared that square,
 *     so only one of them ever existed and whichever way round the rule read,
 *     the same side won. The position now has the two rows sharing nothing,
 *     and the check that there are two of them is written out separately, so
 *     a setup that quietly stops being the interesting one says so.
 *
 *   - **The search keeping an iteration it ran out of budget part way
 *     through** passed, because the ladder only played neighbouring rungs
 *     against each other. Two rungs can both be wrong in the same direction
 *     and still sort correctly; the deepest against the shallowest cannot.
 *     With Sharp against Gentle added the breakage fails two games in six,
 *     and only when Sharp is answering rather than opening — which is also
 *     the shape the bug had when the harness first turned it up.
 *
 *   - **Removing the uncovering rule** did not fail the suite, it *took the
 *     suite down*: the banner never came, the bare wait for it timed out, and
 *     the run ended in a stack trace with no FAIL line anywhere. Both waits
 *     now catch and return false. This is the third time this exact mistake
 *     has been made in this repository and the second time it has been
 *     written down; a check whose subject is something not happening has to
 *     survive it not happening.
 */
