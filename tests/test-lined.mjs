/* lined-paper.html — the paper is a stylesheet, so nearly everything here is
   measured off pixels rather than read off a function.

   The page says three drawings of one ruling cannot disagree: the background
   gradients, the SVG and the PNG. That claim is the suite's main job. The way
   to check it is to put the CSS on an element, rasterise the SVG at the same
   size, and hold the two pictures against each other — which is how the half
   a line-width the two used to differ by was found, and the whole line the
   SVG used to be missing off the top edge. */

import { chromium, CHROMIUM_BIN, WORK, scoring } from './lib/env.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const URL = 'http://127.0.0.1:8099/lined-paper.html';
const { ok, done } = scoring();
const browser = await chromium.launch({ executablePath: CHROMIUM_BIN });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errs.push(m.text()); });
await page.goto(URL);
await page.waitForFunction(() => window.CLI && document.getElementById('tally').textContent);

const ask = (o) => page.evaluate(o => window.CLI.jobs.paper(o), o);
const PX = 96 / 25.4;

/* The controls live behind the gear, so anything that reaches for one has to
   open it first. Reading a value does not — a hidden input still has one —
   which is the difference between the two kinds of check below. */
const openPanel = async () => {
  if (await page.isHidden('#panel')) await page.click('#gearBtn');
  await page.waitForSelector('#panel', { state: 'visible' });
};

/* ---- measuring a sheet ------------------------------------------------- */

/* Put a picture on the page, screenshot it, and read the pixels back through
   a canvas. Which rows and columns are ruled, and what colours are on it.

   Two things here were learnt the hard way. The paper's colour is the
   commonest colour on the sheet rather than a sample taken somewhere that
   looked blank: at 5 mm spacing the spot picked landed *on a rule*, so every
   rule read as paper and every gap read as ink, and the suite happily
   reported half as many lines twice as far apart. And a millimetre is not a
   whole number of pixels, so the outermost row and column of a 148 mm sheet
   are part paper and part the page behind it — one pixel of border, trimmed,
   or every blank sheet has a line down the edge of it. */
async function profileOf(shotB64) {
  return page.evaluate(async (b64) => {
    const img = await new Promise((done) => {
      const i = new Image(); i.onload = () => done(i);
      i.src = 'data:image/png;base64,' + b64;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const D = g.getImageData(0, 0, c.width, c.height).data;
    const W = c.width, H = c.height;
    const at = (x, y) => { const i = (y * W + x) * 4; return [D[i], D[i + 1], D[i + 2]]; };

    const tally = new Map();
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const [r, gg, b] = at(x, y);
        const k = (r >> 3) * 1024 + (gg >> 3) * 32 + (b >> 3);
        tally.set(k, (tally.get(k) || 0) + 1);
      }
    }
    let best = 0, bestK = 0;
    for (const [k, n] of tally) if (n > best) { best = n; bestK = k; }
    const paper = [((bestK >> 10) & 31) * 8 + 4, ((bestK >> 5) & 31) * 8 + 4, (bestK & 31) * 8 + 4];
    const far = (p) => Math.max(Math.abs(p[0] - paper[0]), Math.abs(p[1] - paper[1]),
                                Math.abs(p[2] - paper[2])) > 26;

    /* Two thresholds. A row three quarters inked is a rule; a row a twelfth
       inked is a line of dots or dashes, which is the only way to tell a
       dashed middle from a solid one and the only way to measure a dot
       grid's pitch at all. */
    const rows = [], cols = [], softRows = [], softCols = [];
    for (let y = 1; y < H - 1; y++) {
      let n = 0;
      for (let x = 1; x < W - 1; x++) if (far(at(x, y))) n++;
      if (n > (W - 2) * 0.75) rows.push(y);
      if (n > (W - 2) * 0.08) softRows.push(y);
    }
    for (let x = 1; x < W - 1; x++) {
      let n = 0;
      for (let y = 1; y < H - 1; y++) if (far(at(x, y))) n++;
      if (n > (H - 2) * 0.75) cols.push(x);
      if (n > (H - 2) * 0.08) softCols.push(x);
    }
    let marked = 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) if (far(at(x, y))) marked++;
    }
    return { W, H, paper, rows, cols, softRows, softCols, marked, of: (W - 2) * (H - 2) };
  }, shotB64);
}

/* Runs of consecutive numbers collapsed to one each: a 0.25 mm rule covers
   one or two pixels, and two pixels is still one line. */
const bands = (ns) => {
  const out = [];
  for (const n of ns) {
    if (out.length && n - out[out.length - 1].at <= 2) out[out.length - 1].at = n;
    else out.push({ at: n, from: n });
  }
  return out.map(b => (b.from + b.at) / 2);
};

async function sheetShot(css) {
  await page.evaluate((css) => {
    const box = document.createElement('div');
    box.id = 'probe';
    box.setAttribute('style', css + ';position:fixed;left:0;top:0;z-index:9');
    document.body.appendChild(box);
  }, css);
  const shot = (await page.locator('#probe').screenshot()).toString('base64');
  await page.evaluate(() => document.getElementById('probe').remove());
  return shot;
}

async function svgShot(svg, mm) {
  await page.evaluate(({ svg, mm }) => {
    const img = document.createElement('img');
    img.id = 'probe2';
    img.setAttribute('style',
      `width:${mm[0]}mm;height:${mm[1]}mm;position:fixed;left:0;top:0;z-index:9`);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    document.body.appendChild(img);
    return img.decode();
  }, { svg, mm });
  const shot = (await page.locator('#probe2').screenshot()).toString('base64');
  await page.evaluate(() => document.getElementById('probe2').remove());
  return shot;
}

// ---- it opens on ruled A4, and the preview is the CSS it prints ----------

{
  const tally = await page.textContent('#tally');
  ok('it opens saying 210 × 297 mm', tally.includes('210 × 297 mm'), tally);
  ok('and in inches as well', tally.includes('8.27 × 11.69 in'), tally);
  ok('and counts the rules on it', /\b42 lines\b/.test(tally), tally);
  ok('the ruling box opens on Ruled', await page.inputValue('#rulingSel') === 'ruled');
  ok('at college ruling, 7.14 mm — nine thirty-seconds of an inch',
     await page.inputValue('#spacingIn') === '7.14', await page.inputValue('#spacingIn'));
  ok('and says which ruled paper that is',
     await page.inputValue('#ruledSel') === 'college', await page.inputValue('#ruledSel'));
  ok('the paper opens white, not themed',
     (await page.inputValue('#paperCol')).toLowerCase() === '#fffefa',
     await page.inputValue('#paperCol'));
  ok('the print rule names the sheet',
     (await page.textContent('#pagesize')).includes('size: 210mm 297mm'),
     await page.textContent('#pagesize'));

  /* The declarations in the panel are the ones drawing the paper behind it.
     Prose claiming that is cheap; this is the check. Every layer, not just
     the image: a size or a position quietly different would be a different
     sheet. Only the width and the height are allowed to differ, because the
     paper on screen is the window and the one in the CSS is a sheet. */
  const PARTS = ['backgroundImage', 'backgroundSize', 'backgroundPosition',
                 'backgroundRepeat', 'backgroundColor'];
  const live = await page.$eval('#sheet', (n, PARTS) => {
    const c = getComputedStyle(n);
    return PARTS.map(k => c[k]);
  }, PARTS);
  const shown = await page.$eval('#cssout', n => n.textContent);
  const made = await page.evaluate(({ css, PARTS }) => {
    const d = document.createElement('div');
    d.setAttribute('style', css);
    document.body.appendChild(d);
    const c = getComputedStyle(d);
    const got = PARTS.map(k => c[k]);
    d.remove();
    return got;
  }, { css: shown, PARTS });
  ok('the CSS in the panel is the CSS drawing the paper behind it',
     PARTS.every((k, i) => live[i] === made[i]),
     PARTS.map((k, i) => live[i] === made[i] ? '' : `${k}: ${live[i]} ||| ${made[i]}`)
       .filter(Boolean).join('  //  ').slice(0, 300));
  ok('and the paper really is the whole window', await page.$eval('#sheet', n => {
    const r = n.getBoundingClientRect();
    return r.width === window.innerWidth && r.height === window.innerHeight
      && r.left === 0 && r.top === 0;
  }), '');
}

// ---- the gear ------------------------------------------------------------

{
  ok('it opens as paper, with nothing on it', await page.isHidden('#panel'),
     'the settings were already open');
  ok('and the gear says so', await page.getAttribute('#gearBtn', 'aria-expanded') === 'false',
     await page.getAttribute('#gearBtn', 'aria-expanded'));

  await page.click('#gearBtn');
  ok('the gear opens the settings', await page.isVisible('#panel'));
  ok('and says so', await page.getAttribute('#gearBtn', 'aria-expanded') === 'true');
  ok('with the focus inside them, not left on the gear',
     await page.evaluate(() => document.activeElement.id) === 'rulingSel',
     await page.evaluate(() => document.activeElement.id));
  ok('and the gear still reachable on top of them',
     await page.evaluate(() => {
       const r = document.getElementById('gearBtn').getBoundingClientRect();
       const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
       return !!on && on.closest('#gearBtn') !== null;
     }), 'something is covering the gear');

  await page.click('#gearBtn');
  ok('the gear closes them again', await page.isHidden('#panel'));
  ok('and hands the focus back', await page.evaluate(() => document.activeElement.id) === 'gearBtn',
     await page.evaluate(() => document.activeElement.id));

  await page.click('#gearBtn');
  await page.keyboard.press('Escape');
  ok('escape closes them', await page.isHidden('#panel'));
  ok('and hands the focus back too',
     await page.evaluate(() => document.activeElement.id) === 'gearBtn',
     await page.evaluate(() => document.activeElement.id));
  await page.keyboard.press('Escape');
  ok('escape with them already shut does nothing at all',
     await page.isHidden('#panel') && (await page.evaluate(() => window.CLI)) !== null);

  await page.click('#gearBtn');
  await page.mouse.click(900, 400);                       // the paper, not the panel
  ok('and so does a press on the paper', await page.isHidden('#panel'));

  await openPanel();
  ok('a control inside them can actually be used',
     await page.isVisible('#rulingSel') && await page.isEnabled('#rulingSel'));
  await page.click('#gearBtn');
}

// ---- the spacing really is the spacing ----------------------------------

for (const spacing of [5, 7.1, 10]) {
  const a = await ask({ ruling: 'ruled', paper: 'a5', spacing, weight: 0.4,
                        margin: false, holes: false });
  const p = await profileOf(await sheetShot(a.css));
  const ys = bands(p.rows);
  const gaps = ys.slice(1).map((y, i) => y - ys[i]);
  const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  ok(`${spacing} mm apart really is ${spacing} mm apart`,
     Math.abs(mean / PX - spacing) < 0.12,
     `${ys.length} rules, ${(mean / PX).toFixed(3)} mm apart`);
  ok(`and there are as many as the page counts (${a.lines})`,
     Math.abs(ys.length - a.lines) <= 1, `drew ${ys.length}, said ${a.lines}`);
}

// ---- the three drawings agree -------------------------------------------

for (const ruling of ['ruled', 'graph', 'dots', 'isometric', 'handwriting', 'music']) {
  /* One of them with the margin on the far side, so the edge the line is
     measured from is in this comparison too. */
  const a = await ask({ ruling, paper: 'a5', margin: true, holes: true, weight: 0.5,
                        marginSide: ruling === 'graph' ? 'right' : 'left' });
  const css = await profileOf(await sheetShot(a.css));
  const svg = await profileOf(await svgShot(a.svg, a.mm));
  ok(`${ruling}: the SVG is the same size as the CSS sheet`,
     css.W === svg.W && css.H === svg.H, `${css.W}×${css.H} vs ${svg.W}×${svg.H}`);
  const cr = bands(css.rows), sr = bands(svg.rows);
  const cc = bands(css.cols), sc = bands(svg.cols);
  ok(`${ruling}: the SVG rules the same rows`,
     cr.length === sr.length && cr.every((y, i) => Math.abs(y - sr[i]) <= 1.5),
     `css ${cr.slice(0, 5)} … (${cr.length})  svg ${sr.slice(0, 5)} … (${sr.length})`);
  ok(`${ruling}: and the same columns`,
     cc.length === sc.length && cc.every((x, i) => Math.abs(x - sc[i]) <= 1.5),
     `css ${cc.slice(0, 5)} … (${cc.length})  svg ${sc.slice(0, 5)} … (${sc.length})`);
  /* Dots and isometric rule no whole row at all, so the row check would pass
     on two blank sheets. How much ink is on them has to agree too — within a
     quarter, because a gradient's hard stop and a stroke's antialiased edge
     do not round the same way and an angled line is nearly all edge. A fifth
     of the ink is still far less than a whole missing family, which on
     isometric paper would be a third. */
  const more = Math.max(css.marked, svg.marked);
  ok(`${ruling}: and marks about as much of the sheet`,
     more > 0 && Math.abs(css.marked - svg.marked) / more < 0.25,
     `css ${css.marked}, svg ${svg.marked}, of ${css.of}`);
}

// ---- the thinnest rule the page offers is still drawn --------------------

/* The check the whole page turns on, and the one it did not have.

   A quarter of a millimetre — the weight it opens at — is 0.945 of a pixel
   on an ordinary screen, and a repeating gradient left to size itself is
   rasterised once across the whole element: forty-odd stripes into one
   image, point-sampled, and five of thirty lines simply are not there. It
   looks like paper with the ruling worn off in bands. Sized to one period
   the browser draws one tile and repeats it, and every line is drawn.

   Every other check here uses a heavier line, because a heavier line is
   easier to measure — which is exactly why none of them noticed. This one
   uses the default, at one device pixel to the CSS pixel, and asks for two
   things: that the lines are all there, and that the gaps between them are
   all the same. The second is what the bug breaks loudest — 27 px, then 53,
   then 27. */
{
  for (const [ruling, spacing, apart] of [['ruled', 7.1, 7.1], ['graph', 5, 5],
                                          ['music', 2.2, 2.2]]) {
    const a = await ask({ ruling, paper: 'a5', spacing, weight: 0.25,
                          margin: false, holes: false });
    const p = await profileOf(await sheetShot(a.css));
    const ys = bands(p.rows);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]);
    const spread = Math.max(...gaps) - Math.min(...gaps);
    /* Against the flat lines in the SVG rather than the whole tally, since
       squared paper counts its uprights in that too. Two of leeway, because
       a rule sitting on the very top or bottom edge is half off the sheet
       and the border is trimmed before anything is measured. */
    const flat = [...a.svg.matchAll(/<line x1="[-\d.]+" y1="([-\d.]+)" x2="[-\d.]+" y2="([-\d.]+)"/g)]
      .filter((m) => m[1] === m[2]).length;
    ok(`${ruling} at a quarter of a millimetre draws every rule it counts`,
       ys.length >= flat - 2, `drew ${ys.length}, the SVG has ${flat}`);
    /* Music alternates a step and a gap on purpose; the rest should not vary
       by more than the pixel a sub-pixel line rounds into. */
    ok(`and the gaps between them are even`,
       ruling === 'music' ? spread < apart * PX * 3.2 : spread <= 2,
       `${ys.length} rules, gaps ${Math.min(...gaps)}–${Math.max(...gaps)} px`);
  }
}

// ---- each ruling is the thing it is called ------------------------------

{
  const look = async (o) => profileOf(await sheetShot((await ask(o)).css));
  const base = { paper: 'a5', margin: false, holes: false, weight: 0.4 };

  const ruled = await look({ ...base, ruling: 'ruled' });
  ok('ruled paper has rules across and none down',
     ruled.rows.length > 20 && ruled.cols.length === 0,
     `${ruled.rows.length} rows, ${ruled.cols.length} cols`);

  const graph = await look({ ...base, ruling: 'graph' });
  ok('graph paper has both', graph.rows.length > 20 && graph.cols.length > 20,
     `${graph.rows.length} rows, ${graph.cols.length} cols`);

  const dots = await look({ ...base, ruling: 'dots', spacing: 6 });
  ok('a dot grid rules neither, and is not blank',
     dots.rows.length === 0 && dots.cols.length === 0 && dots.marked > 200,
     `${dots.rows.length} rows, ${dots.cols.length} cols, ${dots.marked} marked`);
  const pitch = (ns) => {
    const b = bands(ns), g = b.slice(1).map((v, i) => v - b[i]);
    return g.reduce((s, n) => s + n, 0) / g.length / PX;
  };
  ok('and stands the same distance apart both ways',
     Math.abs(pitch(dots.softCols) - 6) < 0.15 && Math.abs(pitch(dots.softRows) - 6) < 0.15,
     `${pitch(dots.softCols).toFixed(3)} mm across, ${pitch(dots.softRows).toFixed(3)} mm down`);

  const iso = await look({ ...base, ruling: 'isometric' });
  ok('isometric has uprights but no rules across',
     iso.cols.length > 10 && iso.rows.length === 0,
     `${iso.rows.length} rows, ${iso.cols.length} cols`);

  const blank = await look({ ...base, ruling: 'blank' });
  ok('blank paper is blank', blank.marked === 0, `${blank.marked} marked`);

  /* Five lines at the spacing asked for, then a wider gap, over and over —
     and nothing in between those two distances anywhere on the sheet. The
     width of the gap is the page's business and is not repeated here; that it
     is a gap, and that there is one of them for every four steps, is not. */
  const music = await look({ ...base, ruling: 'music', spacing: 3 });
  const ys = bands(music.rows);
  const gaps = ys.slice(1).map((y, i) => (y - ys[i]) / PX);
  const cut = (Math.min(...gaps) + Math.max(...gaps)) / 2;
  const tight = gaps.filter(g => g < cut), wide = gaps.filter(g => g >= cut);
  const mean = (a) => a.reduce((s, n) => s + n, 0) / a.length;
  const between = gaps.filter(g => Math.abs(g - mean(tight)) > 0.25
                                && Math.abs(g - mean(wide)) > 0.25);
  ok('music paper is staves of five at the spacing asked for',
     Math.abs(mean(tight) - 3) < 0.2 && tight.length >= wide.length * 3.5
     && tight.length <= wide.length * 4 && wide.length >= 5,
     `${ys.length} lines, ${tight.length} steps of ${mean(tight).toFixed(2)} mm, `
     + `${wide.length} gaps`);
  ok('with a wider gap between them and nothing in between the two',
     mean(wide) > mean(tight) * 2.5 && between.length === 0,
     `steps ${mean(tight).toFixed(2)} mm, gaps ${mean(wide).toFixed(2)} mm, `
     + `${between.length} neither`);

  /* A band of the height asked for, a narrower gap after it, and in the
     middle of each band a line that is ink without being a rule. That last
     clause is the whole of the difference between a dashed middle and a
     solid one, and nothing else here would notice. */
  const hand = await look({ ...base, ruling: 'handwriting', spacing: 8 });
  const hw = bands(hand.rows);
  const steps = hw.slice(1).map((y, i) => (y - hw[i]) / PX);
  const mid = (a) => a.reduce((s, n) => s + n, 0) / a.length;
  const evens = mid(steps.filter((_, i) => i % 2 === 0));
  const odds = mid(steps.filter((_, i) => i % 2 === 1));
  ok('handwriting paper alternates a writing band and a gap',
     hw.length >= 10 && Math.abs(evens - odds) > 0.8
     && (Math.abs(evens - 8) < 0.25 || Math.abs(odds - 8) < 0.25),
     `${hw.length} rules, alternating ${evens.toFixed(2)} and ${odds.toFixed(2)} mm`);
  const dashes = bands(hand.softRows)
    .filter((y) => !hw.some((s) => Math.abs(s - y) <= 2.5));
  ok('with a dashed middle that is ink without being a rule',
     dashes.length >= hw.length / 2 - 1 && dashes.length <= hw.length / 2 + 1,
     `${hw.length} rules, ${dashes.length} dashed lines between them`);
}

// ---- the margin line and the punch holes --------------------------------

{
  const a = await ask({ ruling: 'blank', paper: 'a4', margin: true, marginAt: 40,
                        marginColour: '#ff0000', holes: false });
  const p = await profileOf(await sheetShot(a.css));
  const xs = bands(p.cols);
  ok('the margin line stands where it was put',
     xs.length === 1 && Math.abs(xs[0] / PX - 40) < 0.6,
     `columns at ${xs} px, wanted ${(40 * PX).toFixed(1)}`);

  /* Where it is, in the colour it is: the margin line is the one thing on
     the sheet with a colour of its own, and a page that drew it in the line
     colour would pass every check above. */
  const colour = await page.evaluate(async (b64) => {
    const img = await new Promise(done => {
      const i = new Image(); i.onload = () => done(i); i.src = 'data:image/png;base64,' + b64;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    const D = c.getContext('2d').getImageData(Math.round(40 * 96 / 25.4), 100, 2, 1).data;
    return [D[0], D[1], D[2]];
  }, await sheetShot(a.css));
  ok('and in the colour it was given', colour[0] > 200 && colour[1] < 90 && colour[2] < 90,
     JSON.stringify(colour));

  /* A punch puts four holes 80 mm apart in A4 and three at 4¼ inches in
     Letter, and a sheet too short for the whole set gets fewer. */
  const holesOn = async (o) => {
    const b = await ask({ ruling: 'blank', margin: false, holes: true, ...o });
    return (b.svg.match(/<circle /g) || []).length;
  };
  ok('A4 is punched four times', await holesOn({ paper: 'a4' }) === 4);
  ok('US Letter three', await holesOn({ paper: 'letter' }) === 3);
  ok('A5 twice', await holesOn({ paper: 'a5' }) === 2);
  ok('and A4 on its side loses one, the way a punch would',
     await holesOn({ paper: 'a4', turn: 'landscape' }) === 3,
     String(await holesOn({ paper: 'a4', turn: 'landscape' })));
  ok('with the holes off there are none',
     (((await ask({ ruling: 'blank', holes: false, margin: false, paper: 'a4' }))
       .svg.match(/<circle /g)) || []).length === 0);
}

// ---- paper, orientation, colour -----------------------------------------

{
  const land = await ask({ ruling: 'ruled', paper: 'a4', turn: 'landscape' });
  ok('landscape swaps the sheet over',
     land.mm[0] === 297 && land.mm[1] === 210, JSON.stringify(land.mm));
  ok('and the print rule follows it',
     (await page.textContent('#pagesize')).includes('size: 297mm 210mm'),
     await page.textContent('#pagesize'));

  await ask({ turn: 'portrait' });
  const night = await ask({ preset: 'Night', ruling: 'ruled', paper: 'a5' });
  ok('a ready-made set puts all three colours in at once',
     night.colours.paper === '#14161a' && night.colours.line === '#39485c'
     && night.colours.margin === '#7a4a52', JSON.stringify(night.colours));
  const p = await profileOf(await sheetShot(night.css));
  ok('and the dark one really is dark', night.colours.paper === '#14161a'
     && p.paper[0] < 40 && p.paper[1] < 40, JSON.stringify(p.paper));

  let refused = '';
  try { await ask({ paperColour: 'papyrus' }); } catch (e) { refused = e.message; }
  ok('a colour the browser cannot read is refused rather than ignored',
     /#rrggbb/.test(refused), refused || 'it was taken');
  ok('and the sheet is as it was', (await page.inputValue('#paperCol')) !== 'papyrus');

  let badRuling = '';
  try { await ask({ ruling: 'tartan' }); } catch (e) { badRuling = e.message; }
  ok('an unknown ruling comes back with the real list',
     /isometric/.test(badRuling) && /music/.test(badRuling), badRuling);
}

// ---- picking a ruling moves the spacing with it --------------------------

{
  await page.reload();
  await page.waitForFunction(() => window.CLI);
  await openPanel();
  await page.selectOption('#rulingSel', 'music');
  ok('choosing Music sets the spacing to a stave spacing',
     await page.inputValue('#spacingIn') === '2.2', await page.inputValue('#spacingIn'));
  ok('and says what the number now means',
     (await page.textContent('#spacingLabel')) === 'Between staff lines',
     await page.textContent('#spacingLabel'));
  await page.selectOption('#rulingSel', 'ruled');
  ok('and back again', await page.inputValue('#spacingIn') === '7.14',
     await page.inputValue('#spacingIn'));
}

// ---- wide, college, narrow ----------------------------------------------

/* The three sizes ruled paper is actually sold in, which were a datalist on
   the spacing box nobody would ever find. Each one is a spacing and nothing
   more, so the check is that the name puts the number in and that the paper
   really comes out at that number — not that a select changed. */
{
  await openPanel();
  await page.selectOption('#rulingSel', 'ruled');
  ok('the named sizes are only offered for ruled paper',
     await page.isVisible('#ruledRow'), 'the row is not there on ruled paper');
  await page.selectOption('#rulingSel', 'graph');
  ok('and not for squared paper, which has none', await page.isHidden('#ruledRow'));
  await page.selectOption('#rulingSel', 'ruled');

  for (const [name, apart] of [['wide', 8.73], ['college', 7.14], ['narrow', 6.35]]) {
    await page.selectOption('#ruledSel', name);
    ok(`${name} ruled puts ${apart} in the spacing box`,
       await page.inputValue('#spacingIn') === String(apart),
       await page.inputValue('#spacingIn'));
    const a = await ask({ paper: 'a5', weight: 0.4, margin: false, holes: false });
    const p = await profileOf(await sheetShot(a.css));
    const ys = bands(p.rows);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]);
    const mean = gaps.reduce((t, g) => t + g, 0) / gaps.length / PX;
    ok(`and the paper really comes out ${apart} mm apart`,
       Math.abs(mean - apart) < 0.1, `${ys.length} rules, ${mean.toFixed(3)} mm apart`);
  }

  /* The three are the three. A spacing of somebody's own is not one of them
     and the box has to say so rather than leaving the last name showing. */
  await page.fill('#spacingIn', '9');
  await page.dispatchEvent('#spacingIn', 'input');
  ok('a spacing of your own reads as Custom',
     await page.inputValue('#ruledSel') === 'custom', await page.inputValue('#ruledSel'));
  ok('and Custom cannot be chosen, only arrived at',
     await page.$eval('#ruledSel option[value="custom"]', (o) => o.disabled), '');
  await page.selectOption('#ruledSel', 'college');
  ok('and a name picks the size up again',
     await page.inputValue('#spacingIn') === '7.14'
     && await page.inputValue('#ruledSel') === 'college', '');
  await page.click('#gearBtn');
}

// ---- the margin line down either edge ------------------------------------

/* A right-hand margin is measured in from the right edge rather than across
   from nought, which is the only way it can mean the same thing on a sheet
   of A4 and on a window twice as wide. Both of those are checked: the sheet
   through the SVG, the window through what is actually on screen. */
{
  const at = 36;
  const right = await ask({ ruling: 'blank', paper: 'a4', turn: 'portrait',
                            margin: true, marginAt: at, marginSide: 'right', holes: false });
  ok('the CSS measures a right-hand margin in from the right',
     /background-position:\s*right 36mm top 0/.test(right.css),
     right.css.split('\n').find((l) => l.includes('position')) || right.css);
  const line = (right.svg.match(/<line [^>]*stroke="#e4737c"[^>]*\/>/) || [''])[0];
  const x = Number((line.match(/x1="([-\d.]+)"/) || [])[1]);
  ok('and the SVG puts it the same distance in from the sheet edge',
     Math.abs((210 - x) - at) < 0.3, `x = ${x} on a 210 mm sheet`);

  const p = await profileOf(await sheetShot(right.css));
  const xs = bands(p.cols);
  ok('a sheet drawn from that CSS has one line, over on the right',
     xs.length === 1 && Math.abs((p.W - xs[0]) / PX - at) < 0.7,
     `columns at ${xs} of ${p.W} px`);

  /* And on the paper itself, which is the window and not the sheet. A sheet
     of A4 is 210 mm and the window is wider than that, so a margin measured
     across from nought would land in the middle of the screen; measured in
     from the edge it lands where the edge is. */
  await ask({ marginSide: 'right' });
  const screen = await profileOf(
    (await page.locator('#sheet').screenshot()).toString('base64'));
  const sx = bands(screen.cols);
  ok('and the paper on screen measures it from the window edge, not the sheet',
     sx.length === 1 && Math.abs((screen.W - sx[0]) / PX - at) < 0.7,
     `columns at ${sx} of a ${screen.W} px window`
     + `, which is ${(screen.W / PX).toFixed(0)} mm across`);

  await ask({ marginSide: 'left' });
  const leftScreen = await profileOf(
    (await page.locator('#sheet').screenshot()).toString('base64'));
  const lx = bands(leftScreen.cols);
  ok('and the left-hand one from the other edge',
     lx.length === 1 && Math.abs(lx[0] / PX - at) < 0.7,
     `columns at ${lx} of a ${leftScreen.W} px window`);
  await ask({ marginAt: 32 });
}

// ---- the two saves -------------------------------------------------------

{
  await openPanel();
  await page.selectOption('#rulingSel', 'graph');
  await page.selectOption('#sizeSel', 'a5');
  const svgDl = page.waitForEvent('download');
  await page.click('#svgBtn');
  const svg = await svgDl;
  ok('Save SVG names the file after the sheet',
     svg.suggestedFilename() === 'graph-a5.svg', svg.suggestedFilename());
  await svg.saveAs(WORK + '/lined.svg');
  const text = fs.readFileSync(WORK + '/lined.svg', 'utf8');
  ok('and it is an SVG in millimetres',
     text.startsWith('<svg') && text.includes('width="148mm"') && text.includes('height="210mm"'),
     text.slice(0, 90));
  ok('with lines in it', (text.match(/<line /g) || []).length > 40,
     String((text.match(/<line /g) || []).length));

  const pngDl = page.waitForEvent('download');
  await page.click('#pngBtn');
  const png = await pngDl;
  ok('Save PNG too', png.suggestedFilename() === 'graph-a5.png', png.suggestedFilename());
  await png.saveAs(WORK + '/lined.png');
  const head = fs.readFileSync(WORK + '/lined.png').subarray(0, 8);
  ok('and it really is a PNG', head.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
     head.toString('hex'));
  /* 300 dpi on A5 is 1748 × 2480, which is the whole point of saving one. */
  const dim = await page.evaluate(async (b64) => {
    const img = await new Promise(done => { const i = new Image(); i.onload = () => done(i); i.src = 'data:image/png;base64,' + b64; });
    return [img.naturalWidth, img.naturalHeight];
  }, fs.readFileSync(WORK + '/lined.png').toString('base64'));
  ok('at 300 dpi, which is what a printer wants',
     Math.abs(dim[0] - 1748) <= 2 && Math.abs(dim[1] - 2480) <= 2, JSON.stringify(dim));
}

// ---- printing, which is what a sheet of paper is for ---------------------

/* The one thing on this page nothing else can stand in for. The browser is
   asked to print, and the PDF that comes out has to be one page of the paper
   that was chosen, at that paper's size, with the ruling actually on it —
   `@page` says 210mm 297mm and the printer is free to disagree. */
{
  const poppler = (exe, ...args) => {
    try { return execFileSync(exe, args, { encoding: "utf8" }); } catch { return null; }
  };
  if (poppler("pdfinfo", "-v") === null && poppler("pdftoppm", "-v") === null) {
    console.log("SKIP  no poppler here, so the printing goes unchecked");
  } else {
    for (const [paper, turn, pts] of [["a4", "portrait", [595, 842]],
                                      ["letter", "landscape", [792, 612]]]) {
      await ask({ ruling: "ruled", paper, turn, margin: true, holes: false, spacing: 10 });
      const out = `${WORK}/lined-print-${paper}-${turn}.pdf`;
      await page.pdf({ path: out, printBackground: true, preferCSSPageSize: true });
      const said = poppler("pdfinfo", out) || "";
      const size = (said.match(/Page size:\s+([\d.]+) x ([\d.]+)/) || []).slice(1).map(Number);
      ok(`printed ${paper} ${turn} is one page of that paper`,
         /Pages:\s+1\b/.test(said) && Math.abs(size[0] - pts[0]) < 2
         && Math.abs(size[1] - pts[1]) < 2,
         `${said.split("\n").filter((l) => /Page/.test(l)).join(" | ")}`);
    }
    /* And the ruling is on it, at the spacing asked for, measured off the
       printed page rather than off the element it came from. */
    const stem = `${WORK}/lined-print-a4-portrait`;
    if (poppler("pdftoppm", "-png", "-r", "150", "-f", "1", "-l", "1",
                `${stem}.pdf`, stem) !== null && fs.existsSync(`${stem}-1.png`)) {
      const p = await profileOf(fs.readFileSync(`${stem}-1.png`).toString("base64"));
      const ys = bands(p.rows);
      const step = (ys[ys.length - 1] - ys[0]) / (ys.length - 1) / 150 * 25.4;
      ok("and the rules on the printed page are 10 mm apart",
         ys.length >= 28 && Math.abs(step - 10) < 0.1,
         `${ys.length} rules, ${step.toFixed(3)} mm apart`);
      ok("with the margin line down it", bands(p.cols).length === 1,
         `${bands(p.cols).length} columns`);
    }
  }
}

// ---- a PNG out of the hook is the SVG, not a third drawing ---------------

{
  /* `turn` said out loud, because the hook sets the page's real controls and
     the block before this one left them on landscape — which is the page
     behaving correctly and this suite having to say what it means. */
  const a = await ask({ ruling: 'ruled', paper: 'a5', turn: 'portrait', spacing: 10,
                        weight: 0.5, margin: false, holes: false, png: true, dpi: 96 });
  const p = await page.evaluate(async (bytes) => {
    const blob = new Blob([Uint8Array.from(bytes)], { type: 'image/png' });
    const img = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    const D = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const rows = [];
    for (let y = 0; y < c.height; y++) {
      let n = 0;
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (Math.abs(D[i] - 255) > 26 || Math.abs(D[i + 2] - 250) > 26) n++;
      }
      if (n > c.width * 0.75) rows.push(y);
    }
    return { w: c.width, h: c.height, rows };
  }, a.bytes);
  ok('a PNG at 96 dpi is the sheet at CSS size',
     Math.abs(p.w - 148 * PX) <= 2 && Math.abs(p.h - 210 * PX) <= 2, `${p.w}×${p.h}`);
  const ys = bands(p.rows);
  ok('and has the rules the page said it would',
     Math.abs(ys.length - a.lines) <= 1, `drew ${ys.length}, said ${a.lines}`);
}

console.log(errs.length ? 'CONSOLE ERRORS: ' + errs.join(' | ') : 'no console errors');
ok('nothing threw along the way', errs.length === 0, errs.join(' | '));

/* One to look at, because two of the things wrong with this page were found
   by looking at it rather than by any of the above. */
const look = await ctx.newPage();
await look.goto(URL);
await look.waitForFunction(() => window.CLI);
await look.evaluate(() => window.CLI.jobs.paper({ ruling: 'ruled', margin: true, holes: true }));
await look.screenshot({ path: WORK + '/lined-page.png' });
await browser.close();
process.exit(done());

/* Written against a page that had already been caught twice.

   A check for something being *absent* has to survive it being absent. The
   blank sheet's `marked === 0` and the dot grid's `rows.length === 0` are
   both of that shape, and both would read as a pass on a sheet that failed to
   draw at all — which is why each of them is paired with something that has
   to be there: the dot grid also has to have ink on it, and the blank sheet
   is only ever checked beside rulings that are not blank.

   And a drawing agreeing with itself is not a check. The SVG block holds two
   different rasterisers against each other, and it is the only reason anybody
   knew the SVG was a line short at the top edge and half a line-width off
   everywhere else: the page looked right, the figures looked right, and the
   tally and the file disagreed by one. */
