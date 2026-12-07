/* Document Viewer, and mostly its .eml reader: an email is the one format here
   whose file is somebody else's HTML, so what gets through the sanitiser and
   what does not is most of this. */

import { chromium, CHROMIUM_BIN, WORK } from './lib/env.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';

const URL = 'http://127.0.0.1:8099/document-viewer.html';
const D = WORK + '/docs';
/* The locale is pinned because this container has none, and a Chromium with
   no locale cannot name a saved file "Årsräkning.csv" — it falls back to
   "download" and the check below would be measuring the container rather than
   the page. The timezone is pinned for the same reason: a date in a header is
   shown in local time. */
const browser = await chromium.launch({
  executablePath: CHROMIUM_BIN,
  env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
});
const ctx = await browser.newContext({
  viewport: { width: 1200, height: 1000 },
  acceptDownloads: true,
  locale: 'en-US',
  timezoneId: 'UTC',
});
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
// pdf.js is fetched rather than carried, so a checkout with no network logs
// that it could not be — which is the environment talking, not the page.
/* The last two are refusals this suite asks for on purpose — a book with
   DRM and one squeezed a way this page cannot unpack. The page prints the
   error for whoever is looking at the console, which is right; what it says
   on screen is what the checks below read. */
const NOISE = /favicon|404|ERR_NAME|net::|pdf\.js couldn't be loaded|unpkg\.com|it has DRM on it|HUFF\/CDIC/;
page.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) errs.push(m.text()); });
const ok = (n, c, x = '') => console.log((c ? 'PASS' : 'FAIL') + '  ' + n + (c ? '' : '  <<< ' + x));

await page.goto(URL);

/* The status line is stamped first so the wait cannot be satisfied by the
   line the last document left behind — which is how this came to carry on
   before the new one had been read at all. */
const open = async (name) => {
  await page.evaluate(() => { document.getElementById('status').textContent = 'WAITING'; });
  // Cleared first: handing the input the same file twice running is not a
  // change, and the second open would never happen.
  await page.setInputFiles('#fileInput', []);
  await page.setInputFiles('#fileInput', `${D}/${name}`);
  await page.waitForFunction(() => {
    const said = document.getElementById('status').textContent;
    return said && !/^(WAITING|Opening|Reading|Unpacking|Fetching)/.test(said);
  }, null, { timeout: 25000 });
  await page.waitForTimeout(350);
};
const status = () => page.textContent('#status');
const shown = () => page.$eval('#render', r => r.innerText);
const acts = () => page.$$eval('#docacts button', n => n.map(b => b.textContent));
const click = (label) => page.click(`#docacts button:text-is("${label}")`);

/* ---- the formats that were already here still open ---- */

await open('notes.md');
ok('Markdown still opens as a document', (await acts()).join() === 'rendered,source,Copy all'
   && (await shown()).length > 50, (await acts()).join());
await open('sample.docx');
ok('a .docx still opens', /Word document/.test(await status()), await status());
await open('alpha.pdf');
// This page fetches pdf.js rather than carrying it, so a checkout with no
// network cannot exercise the PDF reader. Say so rather than pass on nothing.
const pdfSaid = await status();
if (/pdf\.js couldn't be loaded/.test(pdfSaid)) console.log('NOTE  no network for pdf.js — the PDF reader went unchecked');
else ok('a PDF still opens', /page/i.test(pdfSaid), pdfSaid);
await open('plain.txt');
ok('plain text still opens through the line viewer',
   await page.$eval('#viewport', v => v.classList.contains('on')), await status());

/* ---- the simplest message ---- */

await open('plain.eml');
ok('an .eml opens as an email', /Opened as an email/.test(await status()), await status());
ok('and says so under the name', /· email$/.test(await page.textContent('#docmeta')),
   await page.textContent('#docmeta'));

let text = await shown();
ok('the subject is the heading',
   await page.$eval('#render h1', h => h.textContent) === 'The engine weaves algebraic patterns',
   await page.$eval('#render h1', h => h.textContent));
ok('From, To and Date are laid out as fields',
   await page.$$eval('#render .mailhead dt', n => n.map(d => d.textContent).join()) === 'From,To,Date',
   await page.$$eval('#render .mailhead dt', n => n.map(d => d.textContent).join()));
ok('the Date is shown as a date rather than as the header',
   /\d{1,2}\/\d{1,2}\/\d{4}/.test(text) && !text.includes('+0000'), text.slice(0, 300));
ok('the body is there, hard wrapping and all',
   text.includes('weaves algebraic patterns just as the Jacquard'), text.slice(0, 400));
ok('the headers it does not show are not dumped into the body',
   !text.includes('Return-Path') && !text.includes('ESMTP'), text.slice(0, 400));
const quotes = await page.$$eval('#render .mailtext blockquote',
  n => n.map(q => [q.closest('blockquote:not(:scope)') ? 2 : 1, q.textContent.trim()]));
ok('a quoted passage is set apart rather than run in, and a reply to it sits inside it',
   quotes.length === 2 && /compose music/.test(quotes[0][1])
   && /rules of harmony/.test(quotes[1][1])
   && await page.$$eval('#render .mailtext blockquote blockquote', n => n.length) === 1,
   JSON.stringify(quotes));
ok('and the angle brackets go, since the rule down the side already says it',
   !quotes.some(q => q[1].includes('>')), JSON.stringify(quotes));
const links = await page.$$eval('#render .mailtext a', n => n.map(a => a.getAttribute('href')));
ok('a bare address and a bare URL in plain text are made clickable',
   links.includes('mailto:ada@example.test') && links.includes('https://example.test/notes'),
   JSON.stringify(links));

/* ---- the source view, which is the raw file through the line tools ---- */

ok('a message offers the message and the raw source', (await acts()).slice(0, 2).join() === 'message,source',
   (await acts()).join());
await click('source');
await page.waitForTimeout(300);
ok('the source view hands the file to the line viewer',
   await page.$eval('#viewport', v => v.classList.contains('on')), '');
const raw = await page.$eval('#rows', r => r.innerText);
ok('and the source is the headers too, which the message view hides',
   /Return-Path/.test(raw) && /Content-Type/.test(raw), raw.slice(0, 160));
await click('message');
await page.waitForTimeout(300);
ok('and it goes back to the message', await page.$$eval('#render .mailhead', n => n.length) === 1, '');

/* ---- encoded words, charsets, and the rest of what a real message carries ---- */

await open('latin.eml');
text = await shown();
ok('an encoded-word subject in a one-byte charset comes back as words',
   await page.$eval('#render h1', h => h.textContent) === 'Rechnung für Büro',
   await page.$eval('#render h1', h => h.textContent));
ok('and so does a name in one', text.includes('Jürgen Weiß'), text.slice(0, 200));
ok('a base64 body in iso-8859-1 is decoded with its own charset',
   text.includes('Grüße aus München'), text.slice(0, 400));

await open('rich.eml');
text = await shown();
ok('an encoded-word subject split across two words loses the fold, not a space',
   await page.$eval('#render h1', h => h.textContent) === 'Quarterly notes — brass & cards',
   await page.$eval('#render h1', h => h.textContent));
ok('a quoted-printable part is decoded', (await page.textContent('#status')).includes('plain text'),
   await status());
ok('the message says what it found', /HTML and plain text/.test(await status())
   && /1 attachment and 1 inline image/.test(await status()), await status());

/* ---- somebody else's HTML, which is the whole risk ---- */

ok('nothing in the message runs', await page.evaluate(() => window.__pwned) === undefined,
   String(await page.evaluate(() => window.__pwned)));
ok('no script, style, iframe, form or input survives',
   await page.$$eval('#render script, #render style, #render iframe, #render form, #render input, #render button[type]', n => n.length) === 0, '');
ok('and the <title> of the mail is not shown as text', !text.includes('should not show'), text.slice(0, 400));
ok('a tag that is not on the list is unwrapped rather than losing its words',
   text.includes('Kept, though the section tag is not'), text.slice(0, 600));
ok('the structure that matters comes through',
   await page.$$eval('#render .mailbody h1', n => n.length) === 1
   && await page.$$eval('#render .mailbody li', n => n.length) === 2
   && await page.$$eval('#render .mailbody th', n => n.length) === 2
   && await page.$$eval('#render .mailbody strong, #render .mailbody em', n => n.length) === 2, '');
ok('a colspan is kept, since the table is wrong without it',
   await page.$eval('#render .mailbody th[colspan]', t => t.getAttribute('colspan')) === '2', '');
ok('no style attribute and no bgcolor ride along',
   await page.$$eval('#render .mailbody *', n =>
     n.filter(e => e.hasAttribute('style') || e.hasAttribute('bgcolor') || e.hasAttribute('onerror')).length) === 0, '');
const mailLinks = await page.$$eval('#render .mailbody a', n => n.map(a => [a.getAttribute('href'), a.target]));
ok('a javascript: link is not a link any more, though its words stay',
   mailLinks.length === 1 && mailLinks[0][0] === 'https://example.test/ledger' && mailLinks[0][1] === '_blank'
   && text.includes('do not press this'), JSON.stringify(mailLinks));

/* ---- pictures ---- */

let imgs = await page.$$eval('#render .mailbody img', n => n.map(i => [i.src.slice(0, 5), i.naturalWidth]));
ok('a picture that came inside the message is shown, out of the message',
   imgs.length === 1 && imgs[0][0] === 'blob:' && imgs[0][1] === 12, JSON.stringify(imgs));
ok('one hosted elsewhere is held back, named by where it would come from',
   /\[image from tracker\.example\.test\]/.test(text), text.slice(0, 700));
ok('and an <img> with a target that is neither is just a gap',
   await page.$$eval('#render .mailbody .held', n => n.length) === 2, '');

ok('loading them is offered, not done', (await acts()).includes('Load remote images'), (await acts()).join());
await click('Load remote images');
await page.waitForTimeout(400);
imgs = await page.$$eval('#render .mailbody img', n => n.map(i => i.getAttribute('src')));
ok('asking for them puts them in', imgs.length === 2
   && imgs.some(s => s.startsWith('https://tracker.example.test/')), JSON.stringify(imgs));
ok('and the offer goes away once it has been taken', !(await acts()).includes('Load remote images'),
   (await acts()).join());

/* ---- the plain half of the same message ---- */

ok('both versions are offered when a message carries both',
   (await acts()).includes('HTML') && (await acts()).includes('plain'), (await acts()).join());
await click('plain');
await page.waitForTimeout(350);
text = await shown();
ok('the plain version is the plain version',
   await page.$$eval('#render .mailtext', n => n.length) === 1
   && await page.$$eval('#render .mailbody', n => n.length) === 0
   && text.includes('Café receipts are in the attachment'), text.slice(0, 500));
ok('a picture nothing asked for is listed rather than locked in the file',
   (await page.$$eval('#render .atts li .name', n => n.map(x => x.textContent))).includes('logo.png'),
   JSON.stringify(await page.$$eval('#render .atts li .name', n => n.map(x => x.textContent))));
await click('HTML');
await page.waitForTimeout(350);

/* ---- attachments ---- */

const atts = await page.$$eval('#render .atts li', n => n.map(li => [
  li.querySelector('.name').textContent, li.querySelector('.meta').textContent]));
ok('the attachment is listed with its type and size', atts.length === 1
   && /text\/csv · \d+ B/.test(atts[0][1]), JSON.stringify(atts));
ok('and its name is the one the headers spell across three lines, percent-encoded',
   atts[0][0] === 'Årsräkning.csv', JSON.stringify(atts));

const wait = page.waitForEvent('download', { timeout: 15000 });
await page.click('#render .atts li button:text-is("Save")');
const got = await wait;
const saved = `${WORK}/att.csv`;
await got.saveAs(saved);
ok('saving it gives back the bytes that were in the message',
   got.suggestedFilename() === 'Årsräkning.csv'
   && fs.readFileSync(saved, 'utf8').startsWith('date,item,cost'),
   JSON.stringify([got.suggestedFilename(), fs.readFileSync(saved, 'utf8').slice(0, 40)]));

await page.click('#render .atts li button:text-is("Open here")');
await page.waitForTimeout(600);
ok('and opening it here opens it here',
   /Årsräkning\.csv/.test(await page.textContent('#docname'))
   && (await page.$eval('#rows', r => r.innerText)).includes('brass gears'),
   await page.textContent('#docname'));

/* ---- copying ---- */

await open('rich.eml');
await page.click('#docacts button:text-is("Copy all")');
await page.waitForTimeout(400);
const clip = await page.evaluate(() => navigator.clipboard.readText());
ok('copying gives the message rather than the page furniture',
   /^Subject: Quarterly notes — brass & cards$/m.test(clip)
   && /^From: Grégoire Noël <gregoire@example.test>$/m.test(clip)
   && clip.includes('The figures are settled')
   && /^Attachments: Årsräkning\.csv \(text\/csv · \d+ B\)$/m.test(clip)
   && !/Open here|Save$/m.test(clip), JSON.stringify(clip).slice(0, 400));

/* ---- a message with a message attached to it ---- */

await open('forwarded.eml');
const fwd = await page.$$eval('#render .atts li', n => n.map(li => [
  li.querySelector('.name').textContent, li.querySelector('.meta').textContent]));
ok('a forwarded message is luggage with a name it never had',
   fwd.length === 1 && fwd[0][0] === 'attached-message-1.eml' && /message\/rfc822/.test(fwd[0][1]),
   JSON.stringify(fwd));
ok('and the covering note is the body rather than the whole pile',
   (await shown()).includes('Passing this on') && !(await shown()).includes('2,292,387'),
   (await shown()).slice(0, 300));
await page.click('#render .atts li button:text-is("Open here")');
await page.waitForTimeout(600);
ok('opening it here opens it as the message it is',
   await page.$eval('#render h1', h => h.textContent) === 'The frequency hopping paper'
   && (await shown()).includes('2,292,387'),
   await page.$eval('#render h1', h => h.textContent));

/* ---- a message with no extension on it at all ---- */

await open('message-no-extension');
ok('a file with no extension that is shaped like a message opens as one',
   /Opened as an email/.test(await status())
   && (await shown()).includes('It still has to open as a message'), await status());

/* ---- and the things that look like headers but are not ---- */

await open('notes.md');
ok('Markdown with a colon in its first line is still Markdown',
   (await acts()).includes('rendered'), (await acts()).join());
await open('wide.txt');
ok('a .txt is still text', await page.$eval('#viewport', v => v.classList.contains('on')), '');


/* ---- ebooks ---- */

/* Built here rather than carried in: a book is a zip of XML, or one XML
   file, or a PalmDB of squeezed records, and all three are small enough to
   write out. That also means the awkward cases can be made on purpose —
   a book with DRM on it, one squeezed the one way this page cannot unpack,
   a cover that is an SVG wrapping a picture — which is most of what is
   worth checking. */

const BK = (name) => `${D}/bk-${name}`;

function pngOf(w, h, rgb) {
  const chunk = (tag, data) => {
    const body = Buffer.concat([Buffer.from(tag), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32 ? zlib.crc32(body) : crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < h; y++) {
    rows.push(Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb))));
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/* A ZIP with local headers and a central directory, because that is what the
   page reads: it walks the directory at the end rather than the headers, so
   a writer that only produced the headers would prove nothing. */
function zipOf(files) {
  const locals = [], central = [];
  let at = 0;
  for (const [name, body, store] of files) {
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
    const packed = store ? raw : zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, packed);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x800, 8);
    dir.writeUInt16LE(store ? 0 : 8, 10);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(packed.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt32LE(at, 42);
    central.push(dir, nameBuf);
    at += 30 + nameBuf.length + packed.length;
  }
  const dirBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dirBuf.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, dirBuf, end]);
}

const CH1 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ignored</title>
<style>body{color:#f0f}</style></head><body>
<h1>The First Part</h1>
<p>It was a <em>bright</em> cold day.</p>
<p id="note">A <a href="chapter2.xhtml#end">link onward</a>.</p>
<img src="../images/plate.png" alt="A plate"/>
<script>window.BOOK_RAN = 1;</script>
<p><a href="https://example.com/out">Somewhere else</a></p>
</body></html>`;

const CH2 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ignored</title></head><body>
<h1>The Second Part</h1><p>A <strong>bold</strong> claim.</p>
<p id="end">The end of it.</p></body></html>`;

const COVERPAGE = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Cover</title></head><body>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     viewBox="0 0 60 40"><image width="60" height="40" xlink:href="../images/cover.png"/></svg>
</body></html>`;

const OPF = (withNav) => `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:test</dc:identifier>
    <dc:title>A Test Of Books</dc:title>
    <dc:creator>Ada Pseudonym</dc:creator>
  </metadata>
  <manifest>
    ${withNav ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ''}
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="cv" href="text/cover.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1" href="text/chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/chapter2.xhtml" media-type="application/xhtml+xml"/>
    <item id="p1" href="images/plate.png" media-type="image/png"/>
    <item id="p2" href="images/cover.png" media-type="image/png"/>
  </manifest>
  <spine toc="ncx"><itemref idref="cv"/><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>`;

const NAVDOC = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
<nav epub:type="toc"><ol>
<li><a href="text/cover.xhtml">The Cover</a></li>
<li><a href="text/chapter1.xhtml">The First Part</a></li>
<li><a href="text/chapter2.xhtml">The Second Part</a></li>
</ol></nav></body></html>`;

const NCXDOC = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>
<navPoint id="a"><navLabel><text>NCX Cover</text></navLabel><content src="text/cover.xhtml"/></navPoint>
<navPoint id="b"><navLabel><text>NCX First</text></navLabel><content src="text/chapter1.xhtml"/></navPoint>
</navMap></ncx>`;

const epubFiles = (withNav) => [
  ['mimetype', 'application/epub+zip', true],
  ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" '
    + 'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
    + '<rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/>'
    + '</rootfiles></container>'],
  ['OEBPS/book.opf', OPF(withNav)],
  ...(withNav ? [['OEBPS/nav.xhtml', NAVDOC]] : []),
  ['OEBPS/toc.ncx', NCXDOC],
  ['OEBPS/text/cover.xhtml', COVERPAGE],
  ['OEBPS/text/chapter1.xhtml', CH1],
  ['OEBPS/text/chapter2.xhtml', CH2],
  ['OEBPS/images/plate.png', pngOf(8, 6, [220, 40, 40])],
  ['OEBPS/images/cover.png', pngOf(60, 40, [40, 90, 220])],
];

fs.writeFileSync(BK('book.epub'), zipOf(epubFiles(true)));
fs.writeFileSync(BK('ncx.epub'), zipOf(epubFiles(false)));
// The same bytes under a name that says nothing, to prove the sniffing.
fs.writeFileSync(BK('mystery.zip'), zipOf(epubFiles(true)));

const FB2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"
             xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><book-title>A Fiction Of Books</book-title>
<author><first-name>Boris</first-name><last-name>Imaginary</last-name></author>
</title-info></description>
<body>
<section><title><p>The Opening</p></title>
<p>A line with <emphasis>emphasis</emphasis> in it.</p><empty-line/>
<p>After the blank.</p><image l:href="#pic1"/></section>
<section><title><p>The Closing</p></title>
<poem><stanza><v>A line of verse,</v><v>and a second.</v></stanza></poem></section>
</body>
<binary id="pic1" content-type="image/png">${pngOf(10, 4, [30, 200, 90]).toString('base64')}</binary>
</FictionBook>`;
fs.writeFileSync(BK('book.fb2'), FB2);
fs.writeFileSync(BK('book.fb2.zip'), zipOf([['book.fb2', FB2]]));

fs.writeFileSync(BK('book.cbz'), zipOf([
  ['pages/p01.png', pngOf(12, 9, [200, 30, 30])],
  ['pages/p02.png', pngOf(12, 9, [30, 200, 30])],
  ['pages/p03.png', pngOf(12, 9, [30, 30, 200])],
  ['notes.txt', 'not a page'],
]));

/* PalmDOC, written the way the format wants it so the page's unpacking is
   put through its three cases rather than only its literals. */
function palmdoc(data) {
  const out = [];
  let i = 0;
  while (i < data.length) {
    let bestLen = 0, bestDist = 0;
    for (let d = i - 1; d >= Math.max(0, i - 2047); d--) {
      let l = 0;
      while (l < 10 && i + l < data.length && data[d + l] === data[i + l]) l++;
      if (l > bestLen) { bestLen = l; bestDist = i - d; }
      if (bestLen === 10) break;
    }
    if (bestLen >= 3) {
      const pair = (bestDist << 3) | (bestLen - 3);
      out.push(0x80 | (pair >> 8), pair & 0xff);
      i += bestLen;
      continue;
    }
    const c = data[i];
    if (c === 0x20 && i + 1 < data.length && data[i + 1] >= 0x40 && data[i + 1] < 0x80) {
      out.push(data[i + 1] ^ 0x80); i += 2; continue;
    }
    if (c === 0 || (c >= 0x09 && c < 0x80)) { out.push(c); i++; continue; }
    const run = [];
    while (i < data.length && run.length < 8 && !(data[i] === 0 || (data[i] >= 0x09 && data[i] < 0x80))) {
      run.push(data[i]); i++;
    }
    out.push(run.length, ...run);
  }
  return Buffer.from(out);
}

const MOBI_HTML = Buffer.from('<html><head></head><body>'
  + '<h1>Chapter The First</h1><p>Mobi prose, repeated prose, repeated prose.</p>'
  + '<img recindex="00001"/>'
  + '<mbp:pagebreak/>'
  + '<h1>Chapter The Second</h1><p>The second chapter, and the end.</p>'
  + '</body></html>', 'utf8');

const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a'
  + 'HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAA'
  + 'AAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');

function mobiOf({ compression = 2, encryption = 0, images = [TINY_JPEG] } = {}) {
  const title = Buffer.from('A Mobi Of Books', 'utf8');
  const chunks = [];
  for (let i = 0; i < MOBI_HTML.length; i += 4096) chunks.push(MOBI_HTML.subarray(i, i + 4096));
  const textRecs = chunks.map((c) => (compression === 2 ? palmdoc(c) : Buffer.from(c)));
  const mobi = Buffer.alloc(232);
  mobi.write('MOBI', 0);
  mobi.writeUInt32BE(232, 4);
  mobi.writeUInt32BE(2, 8);
  mobi.writeUInt32BE(65001, 12);
  mobi.writeUInt32BE(1 + textRecs.length, 0x50);
  mobi.writeUInt32BE(16 + 232, 0x54);
  mobi.writeUInt32BE(title.length, 0x58);
  mobi.writeUInt32BE(1 + textRecs.length, 0x6c);
  const head0 = Buffer.alloc(16);
  head0.writeUInt16BE(compression, 0);
  head0.writeUInt32BE(MOBI_HTML.length, 4);
  head0.writeUInt16BE(textRecs.length, 8);
  head0.writeUInt16BE(4096, 10);
  head0.writeUInt16BE(encryption, 12);
  const records = [Buffer.concat([head0, mobi, title, Buffer.from([0])]), ...textRecs, ...images];

  const header = Buffer.alloc(78);
  header.write('book', 0);
  header.write('BOOKMOBI', 60, 'latin1');
  header.writeUInt16BE(records.length, 76);
  const info = Buffer.alloc(records.length * 8);
  let at = 78 + records.length * 8 + 2;
  records.forEach((r, i) => {
    info.writeUInt32BE(at, i * 8);
    info.writeUInt8(0, i * 8 + 4);
    info.writeUInt8(i, i * 8 + 7);
    at += r.length;
  });
  return Buffer.concat([header, info, Buffer.alloc(2), ...records]);
}

fs.writeFileSync(BK('book.mobi'), mobiOf());
fs.writeFileSync(BK('plain.mobi'), mobiOf({ compression: 1 }));
fs.writeFileSync(BK('locked.azw'), mobiOf({ encryption: 1 }));
const huff = mobiOf();
huff.writeUInt16BE(17480, huff.readUInt32BE(78));
fs.writeFileSync(BK('huff.mobi'), huff);

const openBook = async (name) => open(`bk-${name}`);
/* `page.$eval` throws when its selector matches nothing, and "the picture is
   not there" is precisely the failure these checks exist to catch — so two
   breakages took the whole run down with a stack trace instead of printing a
   FAIL. Asked through evaluate with a null for "nothing", every one of them
   survives the thing it is looking for being absent. */
const firstImg = () => page.evaluate(() => {
  const i = document.querySelector('#render img');
  return i ? { w: i.naturalWidth, h: i.naturalHeight, alt: i.alt } : null;
});
const firstHref = () => page.evaluate(() => {
  const a = document.querySelector('#render a');
  return a ? a.getAttribute('href') : null;
});
const meta = () => page.textContent('#docmeta');
const chapters = () => page.$$eval('#docacts option', n => n.map(o => o.textContent));
const pickChapter = (i) => page.selectOption('#docacts select', String(i));

/* --- epub --- */

await openBook('book.epub');
ok('an EPUB opens as a book', /EPUB/.test(await meta()), await meta());
ok('and says whose it is and how long',
   /A Test Of Books/.test(await meta()) && /Ada Pseudonym/.test(await meta())
   && /3 chapters/.test(await meta()), await meta());
ok('its chapters are named out of the EPUB 3 contents list',
   (await chapters()).join('|') === '1. The Cover|2. The First Part|3. The Second Part',
   (await chapters()).join('|'));

{
  const img = await firstImg();
  ok('a cover that is an SVG wrapping a picture still shows the picture',
     !!img && img.w === 60 && img.h === 40, JSON.stringify(img));
}

await pickChapter(1);
await page.waitForTimeout(350);
ok('picking a chapter shows it', /bright cold day/.test(await shown()), (await shown()).slice(0, 60));
{
  const img = await firstImg();
  ok('a picture beside the chapter is found through its relative path',
     !!img && img.w === 8 && img.h === 6, JSON.stringify(img));
}
ok('nothing in the book ran',
   await page.evaluate(() => window.BOOK_RAN === undefined
     && !document.querySelector('#render script, #render style')),
   String(await page.evaluate(() => window.BOOK_RAN)));
ok('a link to another chapter became a link into this page',
   (await firstHref()) === '#chapter-2/end', String(await firstHref()));
ok('and a link out at the web is kept, and kept at arm\'s length',
   await page.$$eval('#render a', as => {
     const out = as.find(a => a.href.startsWith('https://'));
     return !!out && out.rel === 'noopener noreferrer' && out.target === '_blank';
   }), String(await page.$$eval('#render a', as => as.map(a => a.getAttribute('href')).join())));

await openBook('ncx.epub');
ok('a book with no EPUB 3 contents falls back to the NCX',
   (await chapters()).slice(0, 2).join('|') === '1. NCX Cover|2. NCX First',
   (await chapters()).join('|'));

await openBook('mystery.zip');
ok('an EPUB under any name is still an EPUB, because its first entry says so',
   /EPUB/.test(await meta()), await meta());

/* The whole book, which is what puts the filters over more than one chapter. */
await openBook('book.epub');
await click('Whole book as text');
await page.waitForTimeout(600);
const whole = await page.$eval('#viewport', v => v.innerText);
ok('the whole book reads out as text',
   /bright cold day/.test(whole) && /bold/.test(whole) && /The Second Part/.test(whole),
   whole.replace(/\s+/g, ' ').slice(0, 80));
ok('and the line filters are back with it',
   await page.$eval('#viewport', v => v.classList.contains('on')), '');
ok('with a way back to the book', (await acts()).includes('Back to the book'), (await acts()).join());

/* --- fictionbook --- */

await openBook('book.fb2');
ok('an .fb2 opens', /FictionBook/.test(await meta()) && /A Fiction Of Books/.test(await meta()),
   await meta());
ok('and takes its author apart properly', /Boris Imaginary/.test(await meta()), await meta());
ok('its sections are its chapters, named by their titles',
   (await chapters()).join('|') === '1. The Opening|2. The Closing', (await chapters()).join('|'));
ok('its markup becomes markup', await page.$eval('#render', r => !!r.querySelector('em')), '');
{
  const img = await firstImg();
  ok('and a picture out of the base64 at the foot of it decodes',
     !!img && img.w === 10 && img.h === 4, JSON.stringify(img));
}

await openBook('book.fb2.zip');
ok('and a zipped one opens the same way',
   /FictionBook/.test(await meta()) && (await chapters()).length === 2, await meta());

/* --- comics --- */

await openBook('book.cbz');
ok('a .cbz opens as pages rather than chapters',
   /comic/.test(await meta()) && /3 pages/.test(await meta()), await meta());
ok('and the thing that is not a picture is not a page',
   (await chapters()).join('|') === '1. Page 1|2. Page 2|3. Page 3', (await chapters()).join('|'));
{
  const img = await firstImg();
  ok('a page is the picture itself', !!img && img.w === 12 && img.h === 9, JSON.stringify(img));
}

/* --- kindle --- */

await openBook('book.mobi');
ok('a PalmDOC-squeezed .mobi unpacks', /Kindle/.test(await meta()), await meta());
ok('and is cut at its page breaks, with its own headings for names',
   (await chapters()).join('|') === '1. Chapter The First|2. Chapter The Second',
   (await chapters()).join('|'));
ok('its text came back whole', /repeated prose, repeated prose/.test(await shown()),
   (await shown()).slice(0, 70));
{
  const img = await firstImg();
  ok('and a picture out of its records is on the page', !!img && img.w === 1, JSON.stringify(img));
}

await openBook('plain.mobi');
ok('an unsqueezed one reads the same',
   /Kindle/.test(await meta()) && /repeated prose/.test(await shown()), await meta());

await openBook('locked.azw');
ok('a book with DRM on it is named rather than mangled',
   /DRM/.test(await status()) && /no key/.test(await status()), await status());
await openBook('huff.mobi');
ok('and so is the compression this page cannot unpack',
   /HUFF\/CDIC/.test(await status()), await status());


/* HUFF/CDIC, the other way a Kindle file is squeezed. Writing a book in it
   means writing a Huffman table as well, which is the only way to have a file
   in the format at all — nothing but Amazon's own tools produces one, and
   there is no specimen to carry in.

   That makes the usual worry sharper than usual: if the encoder below and the
   decoder in the page share a misreading of the format, they agree with each
   other and the check says nothing. So this table was checked against an
   outside implementation before it was trusted — the fixture was handed to
   the algorithm as the reference publishes it, which decoded it back to the
   text that went in, and only then was the page asked. Two things were wrong
   on the first pass and would not have been found any other way: the HUFF
   header is 0x18 long rather than the 16 its four fields take, and the dict2
   pairs begin at code length one rather than zero.

   The code has to be *complete* — every one of the 2^32 windows has to land
   somewhere — because a code is looked up before the decoder checks whether
   it has run past the end of the data, so the padding in the last byte is
   decoded too. 255 codes of eight bits take all but one byte-worth of the
   space and 16 of twelve bits fill what the last one leaves, which also gets
   both paths: eight bits or fewer is settled in the first table, and anything
   longer has to walk the second to find its own length. */

const PH8 = Array.from({ length: 255 }, (_, i) => Buffer.from([i + 1]));
const PH12 = ['<p>', '</p>', '<h1>', '</h1>', 'the ', 'RECURSE', ' and ', 'ing ',
              '<body>', '</body>', '<html>', '</html>', 'Chapter ', ' of ', '\n', '  ']
  .map((s) => Buffer.from(s, 'latin1'));
const LENGTHS = [[8, PH8.length], [12, PH12.length]];
const P2 = (n) => Math.pow(2, n);

const HUFF = (() => {
  const minRaw = {}, maxRaw = {}, blocks = {};
  const counts = Object.fromEntries(LENGTHS);
  let boundary = P2(32), base = 0;
  for (let L = 1; L <= 32; L++) {
    const n = counts[L] || 0;
    if (n) {
      const top = boundary / P2(32 - L);
      minRaw[L] = top - n;
      maxRaw[L] = base + minRaw[L] + n - 1;
      blocks[L] = base;
      base += n;
      boundary = minRaw[L] * P2(32 - L);
    } else {
      minRaw[L] = boundary / P2(32 - L);
      maxRaw[L] = 0;
    }
  }
  return { minRaw, maxRaw, blocks };
})();

function codeFor(index) {
  for (const [L, n] of LENGTHS) {
    if (index >= HUFF.blocks[L] && index < HUFF.blocks[L] + n) {
      return [HUFF.maxRaw[L] - index, L];
    }
  }
  throw new Error('no code for dictionary entry ' + index);
}

function huffRecord() {
  const off1 = 24, off2 = 24 + 256 * 4;
  const dict1 = new Array(256).fill(0);
  for (const [L, n] of LENGTHS) {
    for (let index = HUFF.blocks[L]; index < HUFF.blocks[L] + n; index++) {
      const [codeRaw] = codeFor(index);
      if (L <= 8) {
        for (let b = codeRaw * P2(8 - L); b < (codeRaw + 1) * P2(8 - L); b++) {
          dict1[b] = HUFF.maxRaw[L] * 256 + 0x80 + L;
        }
      } else {
        dict1[Math.floor(codeRaw / P2(L - 8))] = 9;   // not terminal; walk from 9
      }
    }
  }
  // The header is 0x18, not the 16 its four fields take.
  const head = Buffer.alloc(24);
  head.write('HUFF', 0, 'latin1');
  head.writeUInt32BE(0x18, 4);
  head.writeUInt32BE(off1, 8);
  head.writeUInt32BE(off2, 12);
  const t1 = Buffer.alloc(1024);
  dict1.forEach((v, i) => t1.writeUInt32BE(v >>> 0, i * 4));
  const t2 = Buffer.alloc(256);
  for (let L = 1; L <= 32; L++) {
    t2.writeUInt32BE(HUFF.minRaw[L], (L - 1) * 8);
    t2.writeUInt32BE(HUFF.maxRaw[L], (L - 1) * 8 + 4);
  }
  return Buffer.concat([head, t1, t2]);
}

function cdicRecord(entries) {
  let bits = 8;
  while (P2(bits) < entries.length) bits++;
  const head = Buffer.alloc(16);
  head.write('CDIC', 0, 'latin1');
  head.writeUInt32BE(0x10, 4);
  head.writeUInt32BE(entries.length, 8);
  head.writeUInt32BE(bits, 12);
  const offsets = Buffer.alloc(entries.length * 2);
  const blob = [];
  let at = entries.length * 2;
  entries.forEach(([slice, done], i) => {
    offsets.writeUInt16BE(at, i * 2);
    const len = Buffer.alloc(2);
    len.writeUInt16BE(slice.length | (done ? 0x8000 : 0));
    blob.push(len, slice);
    at += 2 + slice.length;
  });
  return Buffer.concat([head, offsets, ...blob]);
}

const PHRASE_AT = new Map();
PH8.forEach((p, i) => PHRASE_AT.set(p.toString('latin1'), i));
PH12.forEach((p, i) => PHRASE_AT.set(p.toString('latin1'), PH8.length + i));

function huffEncode(parts) {
  const out = [];
  let acc = 0, n = 0;
  for (const part of parts) {
    const [codeRaw, L] = codeFor(PHRASE_AT.get(part));
    acc = acc * P2(L) + codeRaw;
    n += L;
    while (n >= 8) { n -= 8; out.push(Math.floor(acc / P2(n)) & 0xff); acc %= P2(n); }
  }
  if (n) out.push((acc * P2(8 - n)) & 0xff);
  return Buffer.from(out);
}

// Greedy: the longest phrase that fits, else the single byte.
function huffParts(text) {
  const data = Buffer.from(text, 'latin1');
  const longest = PH12.map((p) => p.toString('latin1'))
    .filter((p) => p !== 'RECURSE').sort((a, b) => b.length - a.length);
  const out = [];
  let i = 0;
  while (i < data.length) {
    const here = data.toString('latin1', i);
    const hit = longest.find((p) => here.startsWith(p));
    if (hit) { out.push(hit); i += hit.length; }
    else { out.push(data.toString('latin1', i, i + 1)); i++; }
  }
  return out;
}

const HUFF_HTML = '<html><body><h1>Chapter one</h1><p>the cat and the hat</p>'
  + '<mbp:pagebreak/><h1>Chapter two</h1><p>the end of the book</p></body></html>';
const NESTED = ' [nested] ';

function huffedMobi() {
  const entries = [...PH8.map((p) => [p, true]), ...PH12.map((p) => [p, true])];
  // One phrase is squeezed in its own right, which the decoder has to recurse
  // for — the case that is easiest to leave unwritten and never notice.
  entries[PHRASE_AT.get('RECURSE')] = [huffEncode(huffParts(NESTED)), false];
  const packed = huffEncode([...huffParts(HUFF_HTML), 'RECURSE']);
  const title = Buffer.from('A Huffed Book', 'latin1');
  const mobi = Buffer.alloc(232);
  mobi.write('MOBI', 0, 'latin1');
  mobi.writeUInt32BE(232, 4);
  mobi.writeUInt32BE(2, 8);
  mobi.writeUInt32BE(65001, 12);
  mobi.writeUInt32BE(2, 0x50);
  mobi.writeUInt32BE(16 + 232, 0x54);
  mobi.writeUInt32BE(title.length, 0x58);
  mobi.writeUInt32BE(4, 0x6c);
  mobi.writeUInt32BE(2, 0x70);                 // the HUFF record
  mobi.writeUInt32BE(2, 0x74);                 // it and one CDIC
  const rec0 = Buffer.alloc(16);
  rec0.writeUInt16BE(17480, 0);
  rec0.writeUInt32BE(HUFF_HTML.length + NESTED.length, 4);
  rec0.writeUInt16BE(1, 8);
  rec0.writeUInt16BE(4096, 10);
  return palmDb([Buffer.concat([rec0, mobi, title, Buffer.from([0])]),
                 packed, huffRecord(), cdicRecord(entries)]);
}

/* A record can carry more than text on the end of it, and the flags in the
   header say how much. Written here the way the format wants it, read from
   the back: a size that is its own last byte, then a count of overlap bytes
   in the two low bits of the byte before that. Left on, it is a few bytes of
   rubbish at the end of every record. */
/* Two text records, not one, and that is the whole point of the fixture: the
   reader clamps the joined text to the length the header declares, so rubbish
   on the end of the *last* record falls off by itself and a one-record book
   cannot tell whether anything was stripped at all. With two, what is left on
   the first lands in the middle of the book and takes the tail off the end,
   which is what the check below is looking at. */
function trailingMobi() {
  const one = Buffer.from('<html><body><p>Plain enough prose.</p>', 'latin1');
  const two = Buffer.from('<p>And a second record.</p></body></html>', 'latin1');
  const extra = Buffer.from([0x41, 0x42, 0x02, 0x63, 0x64, 0x65, 0x84]);
  //                         ^filler^  ^count  ^--data--^  ^size (3 + 1)
  const title = Buffer.from('A Trailing Book', 'latin1');
  const mobi = Buffer.alloc(0xf8);
  mobi.write('MOBI', 0, 'latin1');
  mobi.writeUInt32BE(0xf8, 4);
  mobi.writeUInt32BE(2, 8);
  mobi.writeUInt32BE(65001, 12);
  mobi.writeUInt32BE(2, 0x50);
  mobi.writeUInt32BE(16 + 0xf8, 0x54);
  mobi.writeUInt32BE(title.length, 0x58);
  mobi.writeUInt16BE(3, 0xf2);                 // one trailing entry, and overlap
  const rec0 = Buffer.alloc(16);
  rec0.writeUInt16BE(1, 0);                    // not squeezed, so only the tails are at issue
  rec0.writeUInt32BE(one.length + two.length, 4);
  rec0.writeUInt16BE(2, 8);
  rec0.writeUInt16BE(4096, 10);
  return palmDb([Buffer.concat([rec0, mobi, title, Buffer.from([0])]),
                 Buffer.concat([one, extra]), Buffer.concat([two, extra])]);
}

function palmDb(records) {
  const header = Buffer.alloc(78);
  header.write('book', 0, 'latin1');
  header.write('BOOKMOBI', 60, 'latin1');
  header.writeUInt16BE(records.length, 76);
  const info = Buffer.alloc(records.length * 8);
  let at = 78 + records.length * 8 + 2;
  records.forEach((r, i) => {
    info.writeUInt32BE(at, i * 8);
    info.writeUInt8(i, i * 8 + 7);
    at += r.length;
  });
  return Buffer.concat([header, info, Buffer.alloc(2), ...records]);
}

fs.writeFileSync(BK('huffed.mobi'), huffedMobi());
fs.writeFileSync(BK('trailing.mobi'), trailingMobi());

await openBook('huffed.mobi');
ok('a HUFF/CDIC book unpacks rather than being turned away',
   /Kindle/.test(await meta()) && !/HUFF/.test(await status()), await status());
ok('and comes out cut into its chapters',
   (await chapters()).join('|') === '1. Chapter one|2. Chapter two', (await chapters()).join('|'));
ok('with the text the phrases spell',
   /the cat and the hat/.test(await shown()), (await shown()).slice(0, 80));
await pickChapter(1);
await page.waitForTimeout(350);
ok('and a phrase that is itself squeezed is unpacked in its turn',
   /\[nested\]/.test(await shown()), (await shown()).slice(0, 90));

await openBook('trailing.mobi');
/* Asked as "the text is exactly this" rather than "the rubbish is not in
   it": the bytes on the end are AB, a 2, cde and an 0x84, and a check for
   them run together never matched, so leaving every one of them on the book
   passed. */
ok('what is stuck on the end of a record is not part of the book',
   (await shown()).replace(/\s+/g, ' ').trim() === 'Plain enough prose. And a second record.',
   JSON.stringify(await shown()));

/* Nine breakages went through the ebook readers and all nine were caught:
   the cover SVG left for the allowlist to drop, a picture looked up by what
   the markup said rather than where the chapter sits, a chapter handed to
   innerHTML instead of being rebuilt (five checks, the script among them),
   the PalmDOC back-reference a byte short, the NCX never consulted, a locked
   book opened anyway, the spine order ignored, the page-break split removed,
   and the whole-book text read off a holder that was not rendered.

   Two of them were caught only after the suite stopped falling over. `$eval`
   throws when its selector matches nothing, and "there is no picture" is
   exactly what these checks are for, so the two breakages that removed a
   picture took the run down with a stack trace at 54 checks instead of
   printing a FAIL. Every one of them now reads through `evaluate` and gets a
   null back. That is the third time this repository has made that mistake —
   see the foot of test-discord.mjs and of games/test-sieve.mjs — and it is
   always the same shape: a check written against something being absent has
   to survive it being absent.

   Six more went through the HUFF/CDIC reader afterwards and all six were
   caught: the length tables started at nought rather than one, the largest
   code of a length taken as written rather than as the format stores it, a
   phrase that is itself squeezed read as text, the 32-bit window taken from
   the top half of the pair only, the extra-data flags read out of a header
   too short to hold them, and what is stuck on the end of a record left on
   it.

   The last of those took two goes to catch, and the reason is worth keeping.
   The first check asked that the rubbish was not in the text, spelled as the
   letters run together — but it is AB, then a 2, then cde, so it never
   matched and leaving every byte on passed. Asking instead that the text is
   exactly right still passed, because the reader clamps the book to the
   length its header declares and a tail on the *last* record falls off by
   itself. It needed a book of two records, where what is left on the first
   lands in the middle. Two wrong checks in a row for one breakage, and both
   of them looked reasonable. */

console.log(errs.length ? 'CONSOLE ERRORS: ' + errs.join(' | ') : 'no console errors');

await open('rich.eml');
await page.screenshot({ path: WORK + '/docv-eml.png' });
await browser.close();
