/* lined-paper.html, from a terminal.

   A sheet of ruled paper is a stylesheet, and a stylesheet is text, so this
   is the one tool here whose main output is something to paste rather than
   something to look at. The bare command prints the paper's measurements and
   the declarations the page is really using; `--out` saves the same sheet as
   CSS, as SVG, or as a PNG at a stated resolution.

       node cli/run.mjs lined-paper sheet
       node cli/run.mjs lined-paper --ruling graph --spacing 4 --out grid.css
       node cli/run.mjs lined-paper --ruled wide --margin --margin-side right --out sheet.svg
       node cli/run.mjs lined-paper --ruling music --out stave.png --dpi 600
       node cli/run.mjs lined-paper rulings

   Nothing is measured here. The ruling, the paper and the ready-made colours
   are the page's own lists, asked for rather than copied, so `--ruling tartan`
   comes back with the rulings that exist instead of a default. */

import fs from "node:fs";
import path from "node:path";

import { number, oneOf, only } from "../lib/args.mjs";
import { bold, dim, emit, rows, swatch, wrap } from "../lib/out.mjs";

export const page = "lined-paper.html";
export const summary = "ruled, squared, dotted or staved paper as CSS, as SVG "
  + "or as a PNG at a stated resolution";

export const booleans = ["landscape", "margin", "holes"];

export const usage = `a sheet of ruled paper, out of lined-paper.html.

  node cli/run.mjs lined-paper [sheet] [options]
  node cli/run.mjs lined-paper rulings

Commands

  sheet                         the sheet: its measurements, how many rules
                                are on it, and the CSS that draws it. It is
                                what any of the options below mean on their
                                own, and has to be said out loud only when
                                there are none — a command with no arguments
                                and no flags is this help
  rulings                       the rulings, the papers and the ready-made
                                colours the page really has

The sheet

  --ruling <name>               ruled, graph, dots, isometric, handwriting,
                                music or blank. Default ruled
  --ruled wide|college|narrow   which ruled paper, for the ruled ruling. A
                                name for a spacing and nothing more, so
                                --spacing after it wins. Default college
  --spacing <mm>                what the ruling is spaced at. Means a
                                different distance in each one — \`rulings\`
                                says which — and defaults to that ruling's own
  --weight <mm>                 how thick a line is. Default 0.25
  --paper <name>                a4, letter, legal, a5, a3 or square.
                                Default a4
  --landscape                   turn it on its side

Colour

  --preset <name>               School, Cream, Engineer, Grey or Night, the
                                page's own swatches
  --paper-colour <#rrggbb>      the sheet
  --line-colour <#rrggbb>       the ruling
  --margin-colour <#rrggbb>     the margin line

Extras

  --margin                      draw a margin line
  --margin-side left|right      which edge it runs down. Default left
  --margin-at <mm>              how far in from that edge. Default 32
  --holes                       draw the punch holes that paper is filed on —
                                four at 80 mm on the A series, three at 4¼
                                inches on the American sizes

Saving

  --out <file>                  .css, .svg or .png — the ending picks which
  --out <dir>/                  into that directory, under the page's own name
  --format css|svg|png          which, when --out is a directory. Default svg
  --dpi <n>                     for a PNG. Default 300

Anywhere

  --json                        the whole answer, the CSS and the SVG in it
  --help                        this

With no --out nothing is written: you get the sheet's measurements and its
CSS, which is the page as it opens with the declarations printed underneath.`;

const KNOWN = ["ruling", "ruled", "spacing", "weight", "paper", "landscape", "preset",
  "paper-colour", "line-colour", "margin-colour", "margin", "margin-side", "margin-at",
  "holes", "out", "format", "dpi"];

const ENDINGS = { ".css": "css", ".svg": "svg", ".png": "png" };

/* Where to write, and in which of the three. The ending decides when there
   is one, because a stylesheet under a name ending in `.png` is a file that
   lies about itself; `--format` decides when --out is a directory, and the
   two contradicting each other is a sentence rather than a guess. */
function destination(flags) {
  const asked = flags.format === undefined
    ? null
    : oneOf(flags.format, "--format", ["css", "svg", "png"]);
  if (flags.out === undefined) {
    if (asked) throw new Error("--format says how to write it and there is no --out to write");
    return null;
  }
  if (flags.out === true) {
    throw new Error("--out wants somewhere to write: a file, or a directory");
  }
  const said = String(flags.out);
  const full = path.resolve(said);
  const intoDir = /[\\/]$/.test(said)
    || (fs.existsSync(full) && fs.statSync(full).isDirectory());
  if (intoDir) return { dir: full, file: null, format: asked || "svg" };

  const ext = path.extname(full).toLowerCase();
  const fromName = ENDINGS[ext];
  if (!fromName) {
    throw new Error(`--out ${path.basename(full)} has no ending this page writes`
      + " — give it .css, .svg or .png, or a directory");
  }
  if (asked && asked !== fromName) {
    throw new Error(`--format ${asked} and --out ${path.basename(full)} disagree`
      + " — a file named one thing and holding another lies about itself");
  }
  return { dir: path.dirname(full), file: full, format: fromName };
}

/* Everything the flags are asking the page for. The strings are handed over
   as they were typed: which rulings and papers there are, and what a spacing
   may be, is the page's business, and it refuses with the real list. */
function asked(flags) {
  return {
    ruling: flags.ruling,
    ruled: flags.ruled,
    spacing: flags.spacing === undefined ? undefined
      : number(flags.spacing, "--spacing"),
    weight: flags.weight === undefined ? undefined
      : number(flags.weight, "--weight"),
    paper: flags.paper,
    turn: flags.landscape ? "landscape" : "portrait",
    preset: flags.preset,
    paperColour: flags["paper-colour"],
    lineColour: flags["line-colour"],
    marginColour: flags["margin-colour"],
    margin: !!flags.margin,
    marginAt: flags["margin-at"] === undefined ? undefined
      : number(flags["margin-at"], "--margin-at"),
    marginSide: flags["margin-side"],
    holes: !!flags.holes,
  };
}

export async function run({ words, flags, open }) {
  const asJson = !!flags.json;
  only(flags, KNOWN);

  const command = words.length ? words.join(" ") : "sheet";
  if (command !== "sheet" && command !== "rulings") {
    throw new Error(`no command called "${command}" — it is \`sheet\` or `
      + "`rulings`, and the options on their own mean `sheet`");
  }

  if (command === "rulings") {
    const handle = await open();
    try {
      const said = await handle.call("kinds", {});
      emit(said, (d) => [
        "",
        `  ${bold("rulings")}`,
        ...rows(d.rulings.map((r) => [r.id,
          `${r.means.toLowerCase()}, ${r.spacing} mm`
            + (r.note ? dim(`   ${r.note}`) : "")])),
        "",
        `  ${bold("ruled sizes")}   ${dim("--ruled, on the ruled ruling")}`,
        ...rows(d.ruled.map((r) => [r.id,
          `${String(r.mm).padStart(5)} mm   ${r.name}`
            + dim(`   ${r.note}`) + (r.default ? dim("   (default)") : "")])),
        "",
        `  ${bold("papers")}`,
        ...rows(d.papers.map((p) => [p.id,
          `${String(p.mm[0]).padStart(5)} × ${String(p.mm[1]).padStart(5)} mm   ${p.name}`
            + (p.default ? dim("   (default)") : "")])),
        "",
        `  ${bold("ready-made colours")}`,
        ...rows(d.presets.map((p) => [p.name,
          `${swatch(p.paper)} ${p.paper}   ${swatch(p.line)} ${p.line}   `
            + `${swatch(p.margin)} ${p.margin}`])),
        "",
        ...wrap(dim("A spacing means a different distance in each ruling, "
          + "which is what the second column says. Every one of these is a "
          + "name --ruling, --paper or --preset takes.")),
        "",
      ], asJson);
    } finally { await handle.close(); }
    return;
  }

  /* Validate before the browser starts, so a typo and `--help` launch
     nothing. What the page owns — the names, and what a number may be — is
     checked there. */
  const where = destination(flags);
  const dpi = number(flags.dpi, "--dpi", { min: 18, max: 2400 });
  if (dpi !== null && where?.format !== "png") {
    throw new Error("--dpi is how big the PNG comes out, and nothing here is"
      + " writing a PNG — --out something.png, or drop it");
  }
  const want = asked(flags);

  const handle = await open();
  try {
    const said = await handle.call("paper", {
      ...want,
      png: where?.format === "png",
      dpi: dpi === null ? 300 : dpi,
    });

    let wrote = null;
    if (where) {
      const name = `${said.name}.${where.format}`;
      const target = where.file || path.join(where.dir, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (where.format === "png") {
        /* The bytes came out of the tab one number at a time, which is what
           survives structured cloning. */
        fs.writeFileSync(target, Buffer.from(Uint8Array.from(said.bytes)));
      } else {
        fs.writeFileSync(target, where.format === "css" ? said.css + "\n" : said.svg);
      }
      wrote = { path: target, bytes: fs.statSync(target).size };
      delete said.bytes;
    }

    emit({ ...said, wrote }, (d) => [
      "",
      `  ${bold(d.rulingName.toLowerCase())} ${d.paperName}`
        + (d.turned ? " landscape" : "")
        + dim(`   ${d.mm[0]} × ${d.mm[1]} mm · ${d.inches[0]} × ${d.inches[1]} in`),
      "",
      ...rows([
        ["spacing", d.ruling === "blank" ? dim("nothing to space")
          : `${d.spacing} mm` + (d.ruled ? dim(`   ${d.ruled} ruled`) : "")],
        ["line weight", `${d.weight} mm`],
        ["rules drawn", d.lines ? String(d.lines) : dim("none — it is dots or nothing")],
        ["gradient layers", String(d.layers)],
        ["paper", `${swatch(d.colours.paper)} ${d.colours.paper}`],
        ["lines", `${swatch(d.colours.line)} ${d.colours.line}`],
        ["margin line", d.margin === null
          ? dim("off")
          : `${swatch(d.colours.margin)} ${d.colours.margin}   `
            + `${d.margin} mm in from the ${d.marginSide}`],
        ["punch holes", d.holes ? "drawn" : dim("off")],
      ]),
      "",
      ...(d.wrote
        ? [`  ${bold(d.wrote.path)}   ${dim(`${(d.wrote.bytes / 1024).toFixed(1)} KB`)}`,
           ...(d.dpi ? [dim(`  ${d.dpi} dpi`)] : [])]
        : [`  ${d.css.split("\n").join("\n  ")}`,
           "",
           ...wrap(dim("Paste that onto any element and that element is the "
             + "paper. --out writes it, or the same sheet as SVG or PNG.")),
          ]),
      "",
    ], asJson);
  } finally { await handle.close(); }
}
