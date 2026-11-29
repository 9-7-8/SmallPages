/* image-to-poster.html, from a terminal.

   One picture in, one PDF out with a sheet of paper on every page. Nothing
   here works any of it out: the file goes in at the page's own file input,
   the page's own boxes are set, and the bytes the Save button would have
   handed you are written where `--out` says.

       node cli/run.mjs image-to-poster photo.jpg
       node cli/run.mjs image-to-poster photo.jpg --across 4 --out wall.pdf
       node cli/run.mjs image-to-poster photo.jpg --paper letter --landscape
       node cli/run.mjs image-to-poster papers

   The bare command writes nothing and prints the plan — how many sheets,
   how big the finished thing is, and how sharp it will be at that size —
   which is what the page shows before you press anything. That also makes a
   sweep over `--across` cost a browser launch and some arithmetic rather
   than a hundred canvases, because the PDF is only built when there is an
   `--out` to put it in. */

import fs from "node:fs";
import path from "node:path";
import { number, only } from "../lib/args.mjs";
import { bold, dim, emit, rows, wrap } from "../lib/out.mjs";

export const page = "image-to-poster.html";
export const summary = "one picture blown up across a pile of ordinary paper, "
  + "as a PDF with a sheet on every page";

export const booleans = ["landscape", "no-marks", "no-numbers", "no-seams"];

export const usage = `a picture across several sheets of paper, out of
image-to-poster.html.

  node cli/run.mjs image-to-poster <picture> [options]
  node cli/run.mjs image-to-poster papers

Options

  --across <n>                  how many sheets wide the poster is. The one
                                number you choose; how many sheets down
                                follows from the shape of the picture
  --paper a4|letter|a3|…        \`papers\` lists them with their sizes
  --landscape                   turn each sheet, not the poster
  --margin <mm>                 how close to the edge your printer will not
                                go. The default leaves 5 mm and the cut marks
                                show where to trim it off
  --overlap <mm>                how much of its neighbour each sheet carries,
                                for taping rather than butting. The poster
                                comes out the same size either way
  --no-marks                    leave the cut marks off
  --no-numbers                  leave the row and column off each sheet
  --no-seams                    leave the matching marks off the edges

  --format jpg|png              what each sheet is drawn as inside the PDF
  --quality <40-100>            for JPEG; the page's slider sits at 88
  --dpi 150|300|600             a ceiling, never more than the picture has

  --out <file>                  write the PDF here
  --out <dir>/                  write it into that directory, under the name
                                the page's own "Save the PDF" button gives it

  --json                        the whole plan as JSON
  --help                        this

  papers                        the papers and formats this browser has, and
                                what each box will take

With no --out nothing is written and nothing is rendered: you get the plan
for the poster that would have been built.`;

/* Where the file goes. A name ending in a slash, or one that is already a
   directory, means "in there" — and the name inside it is the page's own,
   which is not known until a picture has been opened, so that half waits. */
function destination(flags) {
  if (flags.out === undefined) return null;
  if (flags.out === true) {
    throw new Error("--out wants somewhere to write: a file, or a directory");
  }
  const asked = String(flags.out);
  const full = path.resolve(asked);
  const intoDir = /[\\/]$/.test(asked)
    || (fs.existsSync(full) && fs.statSync(full).isDirectory());
  if (intoDir) return { dir: full, file: null };
  const ext = path.extname(full).toLowerCase();
  if (ext && ext !== ".pdf") {
    throw new Error(`the page writes a PDF, so --out ${path.basename(full)} would be a`
      + " file that lies about itself — give it a .pdf name, or a directory");
  }
  return { dir: path.dirname(full), file: full };
}

/* The picture goes in through the page's own file input, which is the path a
   dropped file takes. The wait is on the counter going up rather than on
   `ready`, so a second picture in one run cannot read the first one's
   answer. A file the browser will not decode says so on screen rather than
   throwing, so that sentence is what comes back here. */
async function handIn(handle, file) {
  const before = await handle.tab.evaluate(() => window.CLI.image().loads);
  await handle.tab.setInputFiles("#fileInput", file);
  await handle.tab.waitForFunction(
    (n) => window.CLI.image().loads > n || window.CLI.image().failed,
    before, { timeout: 60000 });
  const said = await handle.tab.evaluate(() => window.CLI.image());
  if (!said.ready) {
    throw new Error(said.note || `${path.basename(file)} would not open`);
  }
  return said;
}

export async function run({ words, flags, open }) {
  const asJson = !!flags.json;

  if (words.length === 1 && words[0] === "papers") {
    const handle = await open();
    try {
      const said = await handle.call("papers", {});
      emit(said, (d) => [
        "",
        ...rows(d.papers.map((p) => [p.id,
          `${p.note.padEnd(16)}${p.default ? bold("— the default") : ""}`])),
        "",
        ...rows(d.formats.map((f) => [f.ext, dim(f.note)])),
        "",
        ...rows([
          ["across", `${d.across.min} to ${d.across.max}, and sits at ${d.across.default}`],
          ["margin", `${d.margin.min} to ${d.margin.max} mm, and sits at ${d.margin.default}`],
          ["overlap", `${d.overlap.min} to ${d.overlap.max} mm, and sits at ${d.overlap.default}`],
          ["dpi", d.dpi.join(", ")],
        ]),
        "",
        ...wrap(`The page stops at ${d.mostSheets} sheets, which is a wall rather than a`
          + " poster and a great many canvases."),
        "",
      ], asJson);
    } finally { await handle.close(); }
    return;
  }

  /* Everything a typo could be caught by happens before `open()`, so a bad
     flag never costs a browser launch. */
  const file = words[0];
  if (!file) {
    throw new Error("which picture? a path to an image file — or `papers` for the"
      + " sizes this page knows");
  }
  if (words.length > 1) {
    throw new Error(`the page makes one poster at a time, and ${words.length} files were given`);
  }
  const full = path.resolve(file);
  if (!fs.existsSync(full)) throw new Error(`no such file: ${file}`);
  if (fs.statSync(full).isDirectory()) throw new Error(`${file} is a directory`);

  only(flags, ["across", "paper", "landscape", "margin", "overlap", "no-marks",
               "no-numbers", "no-seams", "format", "quality", "dpi", "out"]);

  const dest = destination(flags);
  const asked = {
    across: number(flags.across, "--across", { min: 1, max: 20 }),
    margin: number(flags.margin, "--margin", { min: 0, max: 40 }),
    overlap: number(flags.overlap, "--overlap", { min: 0, max: 40 }),
    quality: number(flags.quality, "--quality", { min: 40, max: 100 }),
    /* Left as it was typed for the page to resolve or refuse, so there is no
       copy of the list of papers kept here to fall out of step with the one
       the boxes are built from. */
    paper: flags.paper === undefined || flags.paper === true ? null : String(flags.paper),
    dpi: flags.dpi === undefined || flags.dpi === true ? null : String(flags.dpi),
    format: flags.format === undefined || flags.format === true
      ? null : String(flags.format).toLowerCase().replace(/^jpeg$/, "jpg"),
    turn: flags.landscape ? "landscape" : null,
    marks: flags["no-marks"] ? false : null,
    numbers: flags["no-numbers"] ? false : null,
    seams: flags["no-seams"] ? false : null,
    bytes: !!dest,
  };
  for (const key of Object.keys(asked)) if (asked[key] === null) delete asked[key];

  const handle = await open();
  try {
    await handIn(handle, full);
    const said = await handle.call("poster", asked);

    let wrote = null;
    if (dest) {
      /* The bytes came out of the tab one number at a time; a short array
         would otherwise be written as a truncated PDF that still opens on
         the first page and fails on the last. */
      if (!said.bytes || said.bytes.length !== said.pdfBytes) {
        throw new Error(`the page sent ${said.bytes ? said.bytes.length : 0} bytes back for a `
          + `${said.pdfBytes}-byte PDF, so nothing was written`);
      }
      const target = dest.file || path.join(dest.dir, said.name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(said.bytes));
      const near = path.relative(process.cwd(), target);
      wrote = near.startsWith("..") ? target : near;
    }

    /* `seamMarks` stays in the answer, unlike the per-sheet file names: it
       is part of what this poster *is* rather than a detail of saving the
       sheets one by one, and a tape-up list is a reasonable thing to want
       out of --json. */
    const { bytes, sheetNames, ...answer } = said;
    answer.wrote = wrote;

    emit(answer, (d) => {
      const lines = [
        "",
        `  ${bold(path.basename(file))}  ${dim(`${d.picture.width}×${d.picture.height}`)}`,
        "",
        ...rows([
          ["finished", `${d.poster.metric}   ${dim(d.poster.imperial)}`],
          ["sheets", `${d.across} × ${d.down} = ${d.sheets}   `
            + dim(`${d.paper.name}${d.paper.turned ? ", turned" : ""}`
              + `, ${Math.round(d.paper.room[0])} × ${Math.round(d.paper.room[1])} mm of room`)],
          ["sharpness", `${d.dpi} dpi   ${dim(d.verdict)}`],
          ["paper used", `${d.used}%   `
            + dim(d.spare < 1 ? "it comes out even" : `${Math.round(d.spare)} mm blank at the foot`)],
        ]),
      ];
      if (d.otherWay) {
        lines.push("", ...wrap(`Turned the other way this picture would use ${d.otherWay.used}%`
          + ` of the paper rather than ${d.used}%, on ${d.otherWay.sheets} sheets.`
          + ` ${d.paper.turned ? "Drop --landscape" : "Add --landscape"} to see it.`));
      }
      if (d.seams) {
        lines.push("", ...wrap("Every seam is marked in the margin of both the sheets that"
          + " meet there — a letter where two sheets join side to side, a number where one"
          + " joins the sheet above or below. Match the marks, then trim."));
      }
      lines.push("",
        d.wrote
          ? `  wrote ${bold(d.wrote)}  ${dim("— print it at 100%, not Fit to page")}`
          : `  ${dim("nothing written — --out <file> builds the PDF")}`,
        "");
      return lines;
    }, asJson);
  } finally { await handle.close(); }
}
