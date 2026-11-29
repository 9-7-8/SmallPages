/* image-to-poster.html — one picture across a pile of paper.
 *
 * The page is arithmetic and then a PDF, so the suite is in two halves. The
 * first holds the arithmetic against sums worked out here by hand, including
 * the one the reference tool this page is modelled on prints on its own
 * screen. The second renders the PDF back to pixels and asks where the
 * picture actually landed: every sheet is sampled at known points and the
 * colour compared with what the painter put at that spot on the poster, so a
 * crop that is off by a tile, a grid read down instead of across, or a y axis
 * the wrong way up all come out as a wrong colour rather than a plausible
 * page count.
 *
 * The fixture is painted rather than carried: a two-dimensional ramp, red
 * rising left to right and green top to bottom, so every point on the poster
 * has a colour that says where it came from.
 */

import { chromium, CHROMIUM_BIN, WORK, scoring } from './lib/env.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const { ok, done } = scoring();
const SITE = 'http://127.0.0.1:8099';
const PAGE = `${SITE}/image-to-poster.html`;
const F = (name) => `${WORK}/${name}`;

/* poppler is the only thing here that is not the browser, and it is used for
   what a browser will not say: how many pages the PDF really has, how big
   they really are, and what they look like rendered. A machine without it
   loses the second half and says so rather than passing it by default. */
let HAVE_POPPLER = true;
const poppler = (exe, ...args) => {
  try {
    return execFileSync(exe, args, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
  } catch {
    HAVE_POPPLER = false;
    return null;
  }
};

/* ------------------------------------------------------------- fixtures -- */

const W = 1500;
const H = 1000;

/* What the painter put at a source pixel. The suite and the fixture read
   this same function, so "where did this bit of the poster come from" has
   one answer rather than two that can drift. */
function inkAt(x, y) {
  return [
    Math.round((x / (W - 1)) * 255),
    Math.round((y / (H - 1)) * 255),
    128,
  ];
}

function drawRamp(path) {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    let at = y * (1 + W * 3);
    raw[at++] = 0;
    for (let x = 0; x < W; x++) {
      const [r, g, b] = inkAt(x, y);
      raw[at++] = r; raw[at++] = g; raw[at++] = b;
    }
  }
  const chunk = (tag, body) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    const middle = Buffer.concat([Buffer.from(tag, 'latin1'), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(middle) >>> 0);
    return Buffer.concat([head, middle, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(path, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

drawRamp(F('poster-ramp.png'));

/* A tall thin one, for the two things a wide picture cannot show: a poster
   that is mostly height, and the sheet count running away. */
function drawTall(path) {
  const w = 300;
  const h = 4000;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    let at = y * (1 + w * 3);
    raw[at++] = 0;
    for (let x = 0; x < w; x++) {
      raw[at++] = (x * 255 / w) | 0; raw[at++] = (y * 255 / h) | 0; raw[at++] = 90;
    }
  }
  const chunk = (tag, body) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    const middle = Buffer.concat([Buffer.from(tag, 'latin1'), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(middle) >>> 0);
    return Buffer.concat([head, middle, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(path, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}
drawTall(F('poster-tall.png'));

/* A PPM is a header and then the bytes, which is the whole reason pdftoppm
   is pointed at it rather than at PNG: no decoder is needed to read one, so
   there is nothing here that could decode it differently from the thing that
   wrote it. */
function readPpm(path) {
  const bytes = fs.readFileSync(path);
  let at = 0;
  const token = () => {
    while (at < bytes.length && [32, 10, 13, 9].includes(bytes[at])) at++;
    if (bytes[at] === 35) { while (bytes[at] !== 10) at++; return token(); }
    let out = '';
    while (at < bytes.length && ![32, 10, 13, 9].includes(bytes[at])) {
      out += String.fromCharCode(bytes[at++]);
    }
    return out;
  };
  const magic = token();
  const w = Number(token());
  const h = Number(token());
  token();                                  // the maximum value, always 255 here
  at++;                                     // exactly one byte of whitespace
  const data = bytes.subarray(at);
  if (magic !== 'P6') throw new Error(`${path} is ${magic}, not P6`);
  return {
    w, h,
    at: (x, y) => {
      const i = (Math.min(h - 1, Math.max(0, Math.round(y))) * w
        + Math.min(w - 1, Math.max(0, Math.round(x)))) * 3;
      return [data[i], data[i + 1], data[i + 2]];
    },
  };
}

const near = (got, want, slack) => got.every((c, i) => Math.abs(c - want[i]) <= slack);

/* ------------------------------------------------------------- the page -- */

const browser = await chromium.launch({ executablePath: CHROMIUM_BIN });
const page = await browser.newPage({ viewport: { width: 1250, height: 1500 } });
const errs = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !/favicon/.test(m.location().url || '')) errs.push(m.text());
});
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));

await page.goto(PAGE);
ok('pdf-lib loaded as a plain script',
  await page.evaluate(() => typeof PDFLib?.PDFDocument === 'function'), '');

await page.setInputFiles('#fileInput', F('poster-ramp.png'));
await page.waitForFunction(() => window.CLI.image().ready, null, { timeout: 30000 });
const opened = await page.evaluate(() => window.CLI.image());
ok('the picture is read at its own size', opened.width === W && opened.height === H,
  `${opened.width}×${opened.height}`);

const poster = (o) => page.evaluate((x) => window.CLI.jobs.poster(x), o);
const refused = async (o) => {
  try { await poster(o); return null; } catch (e) { return String(e.message).split('\n')[0]; }
};

/* ---------------------------------------------------------- the sums -- */

console.log('--- the arithmetic, against sums done by hand ---');

/* The reference tool prints this one on its own screen: four sheets of US
   Letter across, no margin, is a poster 34 inches wide. */
const ref = await poster({ across: 4, paper: 'letter', turn: 'portrait',
                           margin: 0, overlap: 0 });
ok('four sheets of Letter across with no margin is 863.6 mm, which is 34 inches',
  Math.abs(ref.poster.mm[0] - 215.9 * 4) < 0.05
    && Math.abs(ref.poster.mm[0] / 25.4 - 34) < 0.01,
  `${ref.poster.mm[0]} mm`);
ok('and the height is the picture\'s own shape, not the paper\'s',
  Math.abs(ref.poster.mm[1] - ref.poster.mm[0] * (H / W)) < 0.05,
  `${ref.poster.mm[1]} mm against ${(ref.poster.mm[0] * (H / W)).toFixed(1)}`);

const a4 = await poster({ across: 3, paper: 'a4', turn: 'portrait', margin: 5, overlap: 0 });
ok('a 5 mm margin takes 10 mm off each way, so A4 gives 200 × 287 mm of room',
  Math.abs(a4.paper.room[0] - 200) < 0.01 && Math.abs(a4.paper.room[1] - 287) < 0.01,
  JSON.stringify(a4.paper.room));
ok('three of those across is a 600 mm poster', Math.abs(a4.poster.mm[0] - 600) < 0.01,
  `${a4.poster.mm[0]} mm`);
/* 600 wide at 2:3 is 400 tall; 400 over 287 is 1.39 sheets, which is two. */
ok('and two sheets down, because 1.39 sheets down is not a thing',
  a4.down === 2 && a4.sheets === 6, `${a4.across} × ${a4.down}`);
ok('the blank strip is what is left of the second row',
  Math.abs(a4.spare - (2 * 287 - 400)) < 0.05, `${a4.spare} mm`);
/* 1500 dots over 600 mm is 1500 / (600/25.4) = 63.5 an inch. */
ok('the sharpness is the picture\'s dots spread over the finished inches',
  a4.dpi === Math.round(W / (600 / 25.4)), `${a4.dpi} dpi`);
ok('and it is called what 64 dpi is', /step back/.test(a4.verdict), a4.verdict);

/* An overlap is taken off the room each sheet brings, not added to the
   total, so the poster gets smaller rather than the pile getting bigger. */
const lap = await poster({ across: 3, paper: 'a4', turn: 'portrait', margin: 5, overlap: 10 });
ok('an overlap makes the poster smaller, not the pile bigger',
  Math.abs(lap.poster.mm[0] - (3 * 200 - 2 * 10)) < 0.01 && lap.across === 3,
  `${lap.poster.mm[0]} mm`);
ok('and the sharpness goes up, because the same dots cover less wall',
  lap.dpi > a4.dpi, `${lap.dpi} against ${a4.dpi}`);

ok('paper used is the poster over the paper it is printed on',
  a4.used === Math.round((600 * 400) / (6 * 200 * 287) * 100), `${a4.used}%`);

/* Turning the sheets changes the size of the poster as well as the waste, so
   the two are compared on the share of paper that comes back with picture on
   it — which is the only figure that means the same thing both ways round. */
ok('with a wide picture on portrait sheets, the page says to turn them',
  !!a4.otherWay && a4.otherWay.turned === true && a4.otherWay.used > a4.used,
  JSON.stringify(a4.otherWay));
const turned = await poster({ across: 3, paper: 'a4', turn: 'landscape', margin: 5, overlap: 0 });
ok('and turned, it stops saying so', turned.otherWay === null, JSON.stringify(turned.otherWay));
ok('turned really is the better use of the paper', turned.used > a4.used,
  `${turned.used}% against ${a4.used}%`);

/* The check that tells the right rule from the wrong one. A tall picture on
   landscape sheets leaves 147 mm blank where turning it would leave 120, so
   a page comparing blank millimetres would tell you to turn it — and be
   wrong, because both ways use 98% of the paper and turning it only makes
   the poster a different size. Nothing should be said here at all.

   Without this, going back to the blank-millimetre rule breaks nothing: on
   the wide fixture above the two rules happen to agree. */
await page.setInputFiles('#fileInput', F('poster-tall.png'));
await page.waitForFunction((n) => window.CLI.image().loads > n, 1, { timeout: 30000 });
const tallWide = await poster({ across: 2, paper: 'a4', turn: 'landscape',
                                margin: 5, overlap: 0 });
const tallTurned = await poster({ across: 2, paper: 'a4', turn: 'portrait',
                                  margin: 5, overlap: 0 });
ok('turning it would leave fewer blank millimetres — the tempting wrong metric',
  tallTurned.spare < tallWide.spare - 20,
  `${Math.round(tallTurned.spare)} mm against ${Math.round(tallWide.spare)} mm`);
ok('but the paper used is the same either way, so nothing is said',
  tallWide.otherWay === null && Math.abs(tallWide.used - tallTurned.used) <= 1,
  `${tallWide.used}% and ${tallTurned.used}%, suggests `
  + JSON.stringify(tallWide.otherWay));

console.log('--- what it refuses ---');

/* Each box's own ends, which is the refusal anybody actually meets: the
   boxes are where the limits live, and a number off the end of one is a
   sentence rather than a silent clamp. */
ok('a margin off the end of its box is refused, not clamped',
  /margin runs from 0 to 40/.test(await refused({ margin: 100 }) || ''),
  String(await refused({ margin: 100 })));
ok('and so is an overlap',
  /overlap runs from 0 to 40/.test(await refused({ overlap: 100 }) || ''),
  String(await refused({ overlap: 100 })));
ok('a paper it has never heard of is refused with the list it has',
  /the paper here is one of .*a4/.test(await refused({ paper: 'foolscap' }) || ''),
  String(await refused({ paper: 'foolscap' })));

/* A wall rather than a poster. Reached with a tall picture rather than by
   prising a box open, because twenty sheets across of A5 is only two hundred
   sheets when the picture is wide — it takes something 13 times taller than
   it is broad to run the count away. */
const tall = await poster({ across: 2, paper: 'a4', turn: 'portrait', margin: 5, overlap: 0 });
ok('a tall picture comes out as a tall pile',
  tall.down > tall.across * 4 && tall.poster.mm[1] > tall.poster.mm[0] * 10,
  `${tall.across} × ${tall.down}, ${tall.poster.metric}`);
ok('and too many sheets is refused by the count, in a sentence',
  /sheets of paper/.test(await refused({ across: 20, paper: 'a5', margin: 5,
                                         turn: 'portrait' }) || ''),
  String(await refused({ across: 20, paper: 'a5', margin: 5, turn: 'portrait' })));

/* Back to the ramp for the half that reads pixels. Emptied first, because
   Chromium fires no `change` when the file list it is handed matches the one
   already there, and the picture before would answer in its place. */
await page.setInputFiles('#fileInput', []);
await page.setInputFiles('#fileInput', F('poster-ramp.png'));
await page.waitForFunction((n) => window.CLI.image().loads > n, 2, { timeout: 30000 });

/* ------------------------------------------------- and now the paper -- */

console.log('--- the PDF, rendered back to pixels ---');

const built = await poster({ across: 3, paper: 'a4', turn: 'portrait',
                             margin: 5, overlap: 0, bytes: true });
fs.writeFileSync(F('poster.pdf'), Buffer.from(built.bytes));
ok('the PDF is written and starts like one',
  fs.readFileSync(F('poster.pdf')).subarray(0, 5).toString('latin1') === '%PDF-',
  fs.readFileSync(F('poster.pdf')).subarray(0, 8).toString('latin1'));

const info = poppler('pdfinfo', F('poster.pdf'));
if (!info) {
  console.log('SKIP  no poppler here, so the PDF goes unread');
} else {
  ok('one page a sheet', /Pages:\s+6/.test(info), info.split('\n').find((l) => /Pages/.test(l)));
  ok('and every page is the paper that was asked for',
    /595\.276 x 841\.89 pts \(A4\)/.test(info),
    info.split('\n').find((l) => /Page size/.test(l)));

  const labels = poppler('pdftotext', F('poster.pdf'), '-');
  ok('the sheets are numbered by row and column, in the order they are laid out',
    labels.replace(/\s+/g, ' ').includes('R1 C1 · 1 of 6 R1 C2 · 2 of 6 R1 C3 · 3 of 6 '
      + 'R2 C1 · 4 of 6 R2 C2 · 5 of 6 R2 C3 · 6 of 6'),
    labels.replace(/\s+/g, ' ').slice(0, 120));

  /* No upscaling: a sheet carries exactly the dots of the picture that fall
     on it, which for 1500 across three sheets is 500 each. A page that
     invented pixels, or threw them away, shows up here. */
  const images = poppler('pdfimages', '-list', F('poster.pdf'));
  const widths = [...images.matchAll(/^\s*\d+\s+\d+\s+image\s+(\d+)\s+(\d+)/gm)]
    .map((m) => [Number(m[1]), Number(m[2])]);
  ok('one picture on each sheet and no more', widths.length === 6, String(widths.length));
  ok('each one is exactly the dots that fall on it, neither invented nor thrown away',
    widths.every(([w]) => w === 500), JSON.stringify(widths));

  /* The half that matters: where the picture actually landed. Every sheet is
     sampled at three places and the colour held against what the painter put
     at that spot on the poster. */
  execFileSync('pdftoppm', ['-r', '24', F('poster.pdf'), F('poster-page')]);
  const wrongPlace = [];
  const blankLooks = [];
  for (let row = 0; row < built.down; row++) {
    for (let col = 0; col < built.across; col++) {
      const n = row * built.across + col + 1;
      const sheet = readPpm(F(`poster-page-${n}.ppm`));
      /* The printed area is the page inset by the margin on every side, so a
         fraction across the picture is that same fraction of it. */
      const inset = (built.margin / 25.4) * 24;
      const boxW = sheet.w - inset * 2;
      const boxH = sheet.h - inset * 2;
      for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.8]]) {
        const got = sheet.at(inset + boxW * fx, inset + boxH * fy);
        // the same spot, in millimetres down the poster
        const mx = col * built.paper.room[0] + built.paper.room[0] * fx;
        const my = row * built.paper.room[1] + built.paper.room[1] * fy;
        if (my > built.poster.mm[1]) {
          // past the foot of the picture: this is the blank paper to trim
          if (!near(got, [255, 255, 255], 12)) blankLooks.push([n, fx, fy, got]);
          continue;
        }
        const want = inkAt((mx / built.poster.mm[0]) * (W - 1),
                           (my / built.poster.mm[1]) * (H - 1));
        if (!near(got, want, 14)) wrongPlace.push([n, fx, fy, got, want]);
      }
    }
  }
  ok('every sheet carries the part of the picture it should',
    wrongPlace.length === 0, JSON.stringify(wrongPlace.slice(0, 3)));
  ok('and the paper past the foot of the picture is left white',
    blankLooks.length === 0, JSON.stringify(blankLooks.slice(0, 3)));

  /* The margin is the whole reason the default is not zero: nothing may be
     printed in it, or the printer shrinks the page and the seams stop
     meeting. */
  const first = readPpm(F('poster-page-1.ppm'));
  const edge = [first.at(1, 1), first.at(first.w - 2, 1), first.at(1, first.h - 2)];
  ok('the margin really is empty paper', edge.every((c) => near(c, [255, 255, 255], 6)),
    JSON.stringify(edge));
}

/* ------------------------------------------------------------- the knobs -- */

console.log('--- the knobs that change the file ---');

const bare = await poster({ across: 2, paper: 'a4', turn: 'landscape', margin: 5,
                            overlap: 0, numbers: false, marks: false, bytes: true });
fs.writeFileSync(F('poster-bare.pdf'), Buffer.from(bare.bytes));
if (HAVE_POPPLER) {
  ok('with the numbering off there is no text on the sheets at all',
    poppler('pdftotext', F('poster-bare.pdf'), '-').replace(/\s/g, '') === '',
    JSON.stringify(poppler('pdftotext', F('poster-bare.pdf'), '-').slice(0, 60)));
  ok('and turning the paper turns the pages',
    /841\.89 x 595\.276/.test(poppler('pdfinfo', F('poster-bare.pdf'))),
    poppler('pdfinfo', F('poster-bare.pdf')).split('\n').find((l) => /Page size/.test(l)));
}

/* The dpi ceiling is a ceiling and not a target: it caps a sheet that would
   otherwise carry more dots than anyone can print, and does nothing at all
   to a picture that has fewer. */
const capped = await poster({ across: 1, paper: 'a4', turn: 'portrait', margin: 5,
                              overlap: 0, dpi: '150', bytes: true });
fs.writeFileSync(F('poster-capped.pdf'), Buffer.from(capped.bytes));
if (HAVE_POPPLER) {
  const wide = Number((/image\s+(\d+)/
    .exec(poppler('pdfimages', '-list', F('poster-capped.pdf')).split('\n')[2]) || [])[1]);
  ok('a sheet is never given more dots than the ceiling allows',
    wide === Math.round((200 / 25.4) * 150), `${wide} against ${Math.round((200 / 25.4) * 150)}`);
  ok('and the picture had more than that to give', W > wide, `${W} against ${wide}`);
}

const asPng = await poster({ across: 1, paper: 'a4', margin: 5, format: 'png',
                             turn: 'portrait', overlap: 0, bytes: true });
fs.writeFileSync(F('poster-png.pdf'), Buffer.from(asPng.bytes));
if (HAVE_POPPLER) {
  /* `pdfimages -list` names the encoding of the stream, and it has no word
     for PNG: a lossless sheet arrives flate-compressed and reads as "image",
     a lossy one reads as "jpeg". The distinction worth checking is that one
     the page can actually make, which is that they differ. */
  const encOf = (file) => (poppler('pdfimages', '-list', file).split('\n')[2] || '')
    .trim().split(/\s+/)[8];
  ok('a JPEG sheet goes in as a JPEG', encOf(F('poster-capped.pdf')) === 'jpeg',
    encOf(F('poster-capped.pdf')));
  ok('and asking for PNG puts a lossless one in instead',
    encOf(F('poster-png.pdf')) !== 'jpeg' && !!encOf(F('poster-png.pdf')),
    encOf(F('poster-png.pdf')));
  ok('which is the bigger file, as lossless always is',
    fs.statSync(F('poster-png.pdf')).size > fs.statSync(F('poster-capped.pdf')).size,
    `${fs.statSync(F('poster-png.pdf')).size} against `
    + `${fs.statSync(F('poster-capped.pdf')).size}`);
}

/* ---------------------------------------------------------------- the page -- */

console.log('--- the page itself ---');

const shown = await page.evaluate(() => ({
  tally: document.getElementById('tally').textContent.replace(/\s+/g, ' ').trim(),
  canvas: !!document.querySelector('#stage canvas'),
}));
ok('the preview draws something', shown.canvas, String(shown.canvas));
ok('and the tally says all four figures',
  /Finished/.test(shown.tally) && /Sheets/.test(shown.tally)
    && /Sharpness/.test(shown.tally) && /Paper used/.test(shown.tally),
  shown.tally.slice(0, 100));

const narrow = await browser.newPage({ viewport: { width: 390, height: 1400 } });
await narrow.goto(PAGE);
await narrow.setInputFiles('#fileInput', F('poster-ramp.png'));
await narrow.waitForFunction(() => window.CLI.image().ready, null, { timeout: 30000 });
const over = await narrow.evaluate(() => ({
  wide: document.documentElement.scrollWidth > window.innerWidth,
  scroll: document.documentElement.scrollWidth, window: window.innerWidth,
}));
ok('nothing runs off the side of a phone', !over.wide, JSON.stringify(over));
await narrow.screenshot({ path: F('poster-narrow.png'), fullPage: true });
await narrow.close();

await page.screenshot({ path: F('poster-wide.png'), fullPage: true });
ok('nothing threw along the way', errs.length === 0, errs.join(' | '));

console.log(`\n(poppler ${HAVE_POPPLER ? 'was' : 'was not'} available)`);
await browser.close();
process.exit(done());

/* What the deliberate breakages found, and what they did not. Eleven went
 * through the page, one at a time, each run against the whole suite.
 *
 * Six were caught, and the one that caught the most is the one that reads
 * the rendered pixels: laying the grid out down instead of across, cropping
 * every sheet from the left edge of the picture, and laying the rows out
 * bottom to top are all invisible to a page count and a file size, and all
 * three come back as a wrong colour on a sampled sheet. The others — an
 * overlap added instead of subtracted, a part row rounded down, the dpi
 * ceiling ignored, paper used forgetting the sheet count, and an inch of 25
 * millimetres — were caught by the arithmetic half.
 *
 * Three were not breakages at all, which took longer to work out than it
 * should have:
 *
 *   - Drawing the picture at `m` instead of `H - m - roomH` changes nothing,
 *     because the margin is the same on all four sides and the two are the
 *     same number. The vertical placement *is* covered — laying the rows out
 *     bottom to top fails two checks — but not by that.
 *
 *   - Working the sharpness out down the poster rather than across it
 *     changes nothing either: the poster keeps the picture's shape, so the
 *     scale is the same both ways and the two divisions are the same sum.
 *     The only way to get it wrong is to get the inch wrong, which is the
 *     breakage that replaced it.
 *
 *   - Comparing the two orientations on blank millimetres rather than on the
 *     share of paper used — the rule this page started with and rejected —
 *     was caught by nothing, because on a wide picture the two rules happen
 *     to agree. That one was a real gap: the discriminating case is a tall
 *     picture on landscape sheets, where turning it leaves 27 mm less blank
 *     and gains nothing at all, and there is now a check that says so.
 *
 * And one thing covered only in the sense that something else holds it up:
 * the guard against a margin that leaves no room on the sheet cannot fire.
 * The margin box stops at 40 mm and the smallest paper the page knows is A5,
 * which is 148 mm across, so 68 mm of sheet always survives. What the suite
 * checks instead is the box's own end, which is the refusal anybody actually
 * meets. The guard stays because the next paper added might be smaller.
 */
