# vendor

`imgly-background-removal.mjs` is [@imgly/background-removal](https://github.com/imgly/background-removal-js)
v1.7.0 bundled into one ES module, used by [`../remove-background.html`](../remove-background.html).

It is vendored rather than imported from a CDN because the package has a peer
dependency on `onnxruntime-web`, and a bare `import` from a CDN has to resolve
that peer dependency itself. Bundling settles it ahead of time, so the page
depends on nothing but files in this repo and the model weights.

Rebuild it with:

```
npm install @imgly/background-removal@1.7.0 onnxruntime-web@1.21.0 esbuild
echo 'export { removeBackground, preload } from "@imgly/background-removal";' > entry.mjs
npx esbuild entry.mjs --bundle --minify --format=esm --platform=browser \
  --outfile=vendor/imgly-background-removal.mjs
```

The library is AGPL-3.0; its licence text ships inside the bundle.

---

`swatch-books.js` is the thread and Pantone reference data behind
[`../color-picker.html`](../color-picker.html): 4,911 thread colours across 14
manufacturers' charts, and 3,668 Pantone chips in the Solid Coated and Solid
Uncoated books. It defines one global, `window.SWATCH_BOOKS`, holding entries
packed as `code~name~rrggbb;...` strings so that 8,579 swatches cost 160 kB
rather than a megabyte of JSON. The page works without it — the thread tab says
so and everything else carries on.

None of it is ours. Thread charts are Ink/Stitch's palette files, except DMC,
which is FlossVerter's; Pantone values are pantonr's (MIT). PANTONE is a
trademark of Pantone LLC, and nothing here is affiliated with or endorsed by
Pantone or any thread manufacturer. Every value is an sRGB approximation of a
physical thread or ink, which is why the page says so next to the matches.

Rebuild it with:

```
curl -O https://raw.githubusercontent.com/JuliaSzulc/flossverter/main/data/dmc.csv
curl -O https://raw.githubusercontent.com/thompsongl/pantonr/master/dist/pantone.json
for f in "Isacord Polyester" "Madeira Polyneon" "Madeira Rayon" \
         "Robison-Anton Polyester" "Robison-Anton Rayon" "Mettler Poly Sheen" \
         "Gunold Polyester" "Sulky Rayon" "Hemingworth" "Floriani Polyester" \
         "Fil-Tec Glide" "Marathon Polyester" "Anchor"; do
  curl -O --path-as-is \
    "https://raw.githubusercontent.com/inkstitch/inkstitch/main/palettes/InkStitch $f.gpl"
done
```

then pack the `.gpl` files (`R G B<tab>Name  Number` per line), the DMC CSV and
the Pantone entries whose keys end `-c` or `-u` into the two arrays above.

---

`pdfjs/` is Mozilla's PDF.js 3.11.174, which renders the PDF pages in
[`../anything-to-image.html`](../anything-to-image.html). Version 3 rather than the
current one because it still ships a UMD build, and both it and its worker are loaded as
plain scripts, so the page reads a PDF the same opened off the filesystem as it does
served. [`pdfjs/README.md`](pdfjs/README.md) has the reasoning and the command to fetch
them again.

---

`tesseract/` is [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 with
`tesseract.js-core` 7.0.0 and the English model, which reads the text in
[`../images-to-pdf.html`](../images-to-pdf.html). Both are Apache 2.0 and their licences
are beside them.

| File | From |
| --- | --- |
| `tesseract.min.js` | `tesseract.js@7.0.0`, `dist/tesseract.min.js` |
| `worker.min.js` | `tesseract.js@7.0.0`, `dist/worker.min.js` |
| `tesseract-core-simd-lstm.wasm.js` | `tesseract.js-core@7.0.0` |
| `eng.traineddata.gz` | `@tesseract.js-data/eng@1.0.0`, `4.0.0_best_int/` |

Note the core version: `tesseract.js-core`'s `latest` tag points at 6.1.2, which does not
carry the builds tesseract.js 7 asks for, so 7.0.0 has to be named outright.

Only the SIMD LSTM build is here, and `corePath` names that file directly rather than the
folder, because tesseract.js would otherwise feature-detect and ask for one of five
variants at four megabytes each. The wasm-in-JS form is the one it wants. The model is the
quantised `best_int` one at 3 MB rather than the 11 MB standard, which is accurate and a
third of the download.

Fetch them again with:

```
npm pack tesseract.js@7.0.0 tesseract.js-core@7.0.0 @tesseract.js-data/eng@1.0.0
```

---

`pdf-lib/` is [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1, which does the
imposition in [`../tile-pdf-pages.html`](../tile-pdf-pages.html): it can embed a page of
one PDF into another as a form object, resources and all, which is what keeps the text
text and the vectors vector. MIT; the licence is beside it. The UMD build
(`dist/pdf-lib.min.js`, 525 kB) rather than the ES module, so a classic `<script src>`
loads it and the page works off the filesystem.

```
npm pack pdf-lib@1.17.1
```

---

`gifenc/` is [gifenc](https://github.com/mattdesl/gifenc) 1.0.3, the GIF encoder behind
[`../video-to-animation.html`](../video-to-animation.html) and
[`../png-to-swirl-gif.html`](../png-to-swirl-gif.html). MIT.

Upstream ships CommonJS and an ES module and nothing else, and a module script cannot be
fetched from a `file://` folder, so the vendored copy is the CommonJS build with four
lines of scaffolding around it that hand its exports to a `gifenc` global. The swirl page
used to `import()` it from unpkg at run time, which meant it did not work offline; it
uses this now.

`webm-muxer/` is [webm-muxer](https://github.com/Vanilagy/webm-muxer) 5.1.4, which packs
the chunks WebCodecs produces into a WebM file. MIT. Its `build/webm-muxer.js` is already
an IIFE exposing a `WebMMuxer` global, so it is vendored as it comes.

```
npm pack gifenc@1.0.3 webm-muxer@5.1.4
```

---

`mp4-muxer/` is [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) 5.2.2, the same author's
MP4 counterpart to `webm-muxer` above, used by
[`../discord-compressor.html`](../discord-compressor.html). MIT; the licence is beside it.
Like `webm-muxer` its `build/mp4-muxer.js` is already an IIFE exposing an `Mp4Muxer` global, so
it is vendored as it comes.

```
npm pack mp4-muxer@5.2.2
```

It is here because a WebM cannot carry H.264, and H.264 is the only video codec some browsers
will encode &mdash; Safari among them, which is every browser on an iPhone. Without an MP4
container the compressor's whole moving-picture half was unavailable on a phone, which is where
most of the files too big for Discord are. Both muxers are kept rather than one: VP9 in a WebM
is a smaller file than H.264 in an MP4 at the same bitrate, which is the entire point of the
page, so the container follows the codec rather than the other way round.

---

`tfjs/tf.min.js` is [TensorFlow.js](https://github.com/tensorflow/tfjs) 4.22.0, the
runtime the two super-resolution models in
[`../image-upscaler.html`](../image-upscaler.html) run under. Apache 2.0; the licence is
beside it and its banner is in the file. The UMD bundle rather than the ES module,
because the page's worker reaches it with `importScripts`, and the plain `@tensorflow/tfjs`
build rather than a hand-picked set of packages, because it already carries the layers
and graph-model loaders plus the CPU and WebGL backends, which is exactly what is wanted
and nothing has to be resolved at run time.

```
npm pack @tensorflow/tfjs@4.22.0
```

No WebGPU backend: it is a separate package, and WebGL is what every browser that can
run this at all already has. The page asks for WebGL and lets TensorFlow.js fall back to
the CPU on its own, and says in the status line which one answered.

---

`upscaler/` is the upscaling half of the same page: a tiling wrapper and three
converted models.

`upscaler.js` is [@plotdb/upscaler](https://www.npmjs.com/package/@plotdb/upscaler)
0.0.5, ISC licensed, taken as it comes — it ships unminified and commented, so it is
vendored readable rather than built. It is the part that walks a picture through a
fixed-size model in overlapping tiles and feathers them back together, carries the alpha
channel past models that only see colour, and keeps a compiled model in IndexedDB so the
second run of a session starts straight away. It expects a `tf` global, which is why the
file above is loaded first. Its own README is kept beside it as `UPSTREAM-README.md`.

`models/` holds three of the TensorFlow.js conversions that package ships, which are its
author's own, made from the official PyTorch weights and keeping those weights' licences:

| Directory | Original weights | Licence |
| --- | --- | --- |
| `realesrgan/general_fast-64` | `realesr-general-x4v3` interpolated with `realesr-general-wdn-x4v3`, from [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | BSD-3-Clause, `models/realesrgan/LICENSE` |
| `realcugan/4x-conservative-64` | `up4x-latest-conservative.pth`, from [Real-CUGAN](https://github.com/bilibili/ailab/tree/main/Real-CUGAN) | MIT, `models/realcugan/LICENSE` |
| `realcugan/2x-conservative-64` | `up2x-latest-conservative.pth`, same | MIT, same |

The `-64` is the patch size each one was converted at: the graph has a fixed 64 × 64
input, which is why the page tiles rather than handing over a whole picture. Weights are
float16, so the three come to 7.8 MB between them.

```
npm pack @plotdb/upscaler@0.0.5
```

The package carries five more Real-CUGAN denoise variants and an anime-tuned
Real-ESRGAN; they are left out because the page offers one of each model rather than a
menu. The two it does not carry at all are `general_plus` and `anime_plus` — the
RRDBNet-architecture quality models, about 32 MB and 9 MB converted —
and `models/README.md`, kept beside the weights, says where the original `.pth` files
are and what to run to convert them.

---

`qrcode-generator/` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4 by
Kazuhiko Arase, the QR encoder behind [`../qr-code.html`](../qr-code.html). MIT (the notice is at the top of
the file). Its `qrcode.js` is a UMD build that also sets a `qrcode` global when loaded with a plain
script tag, so it is vendored as it comes.

```
npm pack qrcode-generator@1.4.4
```

---

One other people's thing is **not** in here, and the reason is worth writing
down. [`../games/sieve/words.js`](../games/sieve/words.js) is a word list from
[SCOWL](http://wordlist.aspell.net/), the collective work Copyright 2000-2016
Kevin Atkinson, redistributed under its own terms &mdash; which are kept in
[`../games/sieve/WORDS-COPYRIGHT`](../games/sieve/WORDS-COPYRIGHT) and have to
stay with it. By the rule above it belongs in this directory. It is in the
game's own folder instead because
[`../games/MAKING.md`](../games/MAKING.md) asks that a game be copyable on its
own &mdash; folder out, one stylesheet link changed, still a game &mdash; and a
game reaching into `vendor/` is not. The two rules want different things and
self-containment won, so the notice travels with the file rather than with the
directory.

SCOWL is the free lineage of the Scrabble lexicon rather than the lexicon
itself: Collins and TWL, the lists tournaments actually use, are copyrighted
compilations that cannot be redistributed here at all.
