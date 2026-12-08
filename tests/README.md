# Tests

Every page here is a single HTML file that runs in the tab, which means the
only honest way to test one is to open it in a real browser and use it. These
are Playwright suites that do exactly that: load the page from a local server,
click the things a person would click, and check what the page actually did —
the bytes of a saved file, the shape of an audio envelope, the order of pages
in a PDF — rather than that a function returned what it was asked to return.

```sh
node tests/run.mjs              # all of them
node tests/run.mjs rain noise   # the ones whose name contains either
node tests/test-pdfb.mjs        # one, with the server already up on 8099
```

Suites sit in this folder, except the games', which sit in
[`games/`](games/) under it because there are going to be a lot of them and
because a game's tests must not live in the game's own folder. Nothing else
nests.

`run.mjs` starts the static server the suites point at, the caption stub for
the four suites that need it and the relay stub for the one that does, runs
each suite in turn and adds up the result. Nothing is left running afterwards.
Running a suite by hand means starting those yourself — `test-caps-relay.mjs`
with nothing on 8787 fails with the page's Chrome local-network hint, which
reads like a browser problem and is really an empty port. `test-cli.mjs` is
the one that needs nothing started: the command line it is testing serves the
checkout itself, on whatever port is going.

## What it needs

Playwright and a Chromium. `lib/env.mjs` takes both from
[`cli/lib/browser.mjs`](../cli/lib/browser.mjs), which the command line needs
them for too, and they are looked for in this order, so an ordinary checkout
and a container that provides its own both work:

| | Playwright | Chromium |
| --- | --- | --- |
| 1 | `$PLAYWRIGHT_MODULE` (its `index.mjs` or its folder) | `$CHROMIUM_BIN` |
| 2 | `node_modules/playwright` here, in the current folder or in your home folder | `$PLAYWRIGHT_BROWSERS_PATH/chromium-*/chrome-linux/chrome` |
| 3 | a global install, wherever npm keeps those | Playwright's own Chromium, if it was ever installed |
| 4 | | the Chrome or Edge already on the machine |

[`cli/README.md`](../cli/README.md) has the full list of places. So
`npm i -D playwright && npx playwright install chromium` is enough from
nothing, and on a machine with Chrome or Edge,
`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i -g playwright` is. The server and
the stubs are Python 3: `python3`, or `python` or `py` where `python3` is the
Windows Store's placeholder, or `$PYTHON`. `SITE_PORT` moves the server off
8099; `TEST_WORK` moves the scratch directory off `tests/.work`.

The command line keeps a browser profile between runs so that a page's own
storage survives (see *A browser that remembers* in the CLI's README).
`test-cli.mjs` runs every command with `SMALLPAGES_PROFILE=none`, so each one
starts from nothing as a suite should, and checks the kept profile separately
in a folder of its own under `WORK`.

## Writing one

A suite is one file that opens the page in a real browser, uses it, prints a
`PASS` or `FAIL` line per check, and exits non-zero if any failed. `run.mjs`
only starts it and adds the lines up. There is no framework, nothing to
register, and no helper to learn beyond `lib/env.mjs`.

### 1. Check what the page produced

Not what a function returned. Reload the saved PDF and read its text back out,
render the audio through an `OfflineAudioContext` and measure the envelope,
open the saved picture again and read its pixels. Several bugs here survived a
passing test and a quick look, and were caught by a person listening.

Where the page is the only thing in the repo that can read its own output &mdash;
an image encoder, a zip reader, a PDF writer &mdash; hand the file back to the
page rather than writing a reader in the suite to check it. A second reader is
a second implementation, and the two drift. Read bytes directly only for what
no decoder is needed for: a magic number, a PNG's `IHDR`, a string that should
or should not be in there.

### 2. The skeleton

```js
import { chromium, CHROMIUM_BIN, WORK, scoring } from './lib/env.mjs';

const { ok, done } = scoring();
const browser = await chromium.launch({ executablePath: CHROMIUM_BIN });
/* … */
ok('nothing threw along the way', errs.length === 0, errs.join(' | '));
process.exit(done());
```

`scoring()` keeps the tally, so the exit code still means something when the
suite is run on its own rather than through `run.mjs`. Collect `pageerror` and
console errors into a list as you go and assert it is empty at the end &mdash;
filtering the missing favicon on its **location**, not its text, because
Chromium says only *the server responded with a status of 404* and puts the
file nowhere but `m.location()`. A failure the suite causes on purpose, and
that the page is right to log, comes off that list where it is caused, with a
line saying whose it was.

### 3. Draw the fixtures if you can

A picture, a sound or a document the suite can draw for itself does not belong
in the repository. Put the painter in the suite, seed anything random from a
fixed sequence rather than `Math.random`, and give the thing the structure the
page is actually judged on &mdash; flat colour encodes to nothing at any
quality and so cannot show a quality setting doing anything, and upscales
perfectly by any means at all.

What genuinely cannot be drawn goes in `FIXTURES` in `lib/env.mjs`, read
through `WORK`, carrying nobody's content and nothing large. Write scratch
output under `WORK` too, under a name no other suite uses.

### 4. Wait on the answer, not on a stopwatch

`waitForTimeout` passes on a fast machine and reads the *previous* answer on a
slow one, which is a check that silently stops checking. Wait for the thing
you are about to assert, or for a signal the page changes on every new answer:
`image-compressor.html` puts a fresh object URL on its compressed layer each
time it encodes, so that `src` changing is proof the tally underneath is the
new one.

### 5. Prove every check can fail

The step nobody thinks they need. **A suite that passes the first time it is
run has told you nothing yet** &mdash; a check that would pass whatever the
page did looks exactly like a check that works.

So break the page on purpose, one behaviour at a time, and see which check
notices. Keep the page's text in hand, swap one thing for a wrong thing, run
the suite, restore it. Twenty minutes of that is worth more than twenty more
checks. Three things come out of it:

- **A check nothing catches.** Either it is asserting a tautology, or the
  behaviour has a second guard holding it up &mdash; both worth knowing.
- **A behaviour no check covers.** Write the check.
- **A behaviour that cannot be broken from outside.** `image-compressor.html`
  will not enlarge a picture, and nothing could make it: the slider's ceiling
  is the picture itself, so the clamp underneath is never asked to refuse
  anything. The suite lifts the ceiling to get at it. Without that the clamp
  could be deleted and nothing here would notice.

Two of these are already written up where they were found. `test-rain.mjs` has
six checks that were measuring a random variable against a line drawn from one
good run, and between them lost about one run in six. `test-imgc.mjs` came at
it from the other end: 48 checks passed first time, and of seven deliberate
breakages one went unnoticed and one check turned out to be about a browser
default rather than about the page.

**Write down what you could not check, beside the check concerned.** A limit
recorded is a limit the next person can work with; a limit left implied reads
as coverage that is not there.

### 6. If there is randomness in it

Measure the figure over hundreds of runs before drawing a line anywhere near
it, and do not move the line until it goes quiet &mdash; make the
*measurement* steadier instead, and write the spread it came from down beside
it. Keep a null measurement alongside: the same figure read where there is
genuinely nothing to find, so the check is known to still be able to fail.
How repeats are combined matters as much as taking them; `test-rain.mjs`'s
entry below is the long version, and it is worth reading before averaging
anything.

## What is in here

Suites are named for the page they exercise. The ones worth knowing about:

- **`test-rain.mjs`** — the largest. Renders the rain machine through an
  `OfflineAudioContext` and measures what came out: that a gust raises the
  rain band without slamming it to the ceiling, that a thunder swell rises
  over tens of milliseconds rather than ramping up from silence (which is what
  made it sound reversed), that the crack sits at a sane fraction of the body
  at both 160 m and 2.6 km, and that drops are scheduled on the audio clock
  far enough ahead to survive a stalled frame.

  The page is full of `Math.random`, as a rain machine should be, and for a
  while six of these checks were measuring a random variable against a line
  drawn from a single good run. Four of them were caught failing; the other
  two only turned up when every figure was measured a few hundred times to
  see where it really sits. Between them they lost about one run in six.

  The fix was not to move the lines until they went quiet. Each figure was
  measured over hundreds of renders, and then the *measurement* was made
  steadier wherever it could be — only one line actually moved, and it has
  the spread it was derived from written down beside it, along with a null
  measurement showing what the same figure reads when there is genuinely
  nothing to find, so the check is known to still be able to fail.

  The lever is repeating a render, but **how** you combine the repeats is
  the whole thing, and getting it wrong here made one check worse rather
  than better. Averaging envelopes only works when the feature under test is
  time-locked: the swell test applies the same fixed envelope every time and
  only the noise beneath it differs, so the mean of six envelopes is that
  envelope with the wobble taken off. A thunder strike is not like that —
  only its first segment arrives at a predictable moment and the rest land
  where the generator puts them — so averaging those envelopes sharpens the
  first arrival, smears everything after it, drags the peak back towards the
  onset and reports the opposite of what is there. Those checks take the
  median of each figure measured on its own render instead.
- **`test-quote.mjs`** — the quote maker, and the suite where a check turned
  out to be a tautology in the most instructive way available.

  Nearly everything that page does rests on one measurement — how large the
  type has to be to fit the box — so the checks read the ink back off the
  canvas rather than the plan that made it. A webfont that has not arrived
  does not draw wrong, it *measures* wrong: the fitter sizes the quote to the
  fallback's metrics, the real face lands a frame later, and the words run off
  the edge with nothing having complained. The check that catches that sets
  the same quote in Georgia and in League Gothic and insists the two disagree,
  because if the fitter were measuring a fallback they would come out
  identical.

  The instructive part is the photographs. The page fetches them from
  `images.pexels.com`, so the suite intercepts the CDN with `page.route` and
  answers it itself. The first version of the refusal check served the stub
  *without* `Access-Control-Allow-Origin` and asserted the page noticed. It
  passed. It could not have failed: Playwright fulfils a routed request
  inside the browser, past the point where cross-origin rules are applied, so
  a fulfilled response is taken whatever headers it carries. Serving it both
  ways gave identical results, which is what a tautology looks like from the
  outside — a check that would pass whatever the page did.

  What replaced it is two real things. The rejection path is exercised with
  `route.abort`, which is genuinely the same code path a CORS refusal takes,
  because `fetch` reports "the CDN would not have you" and "there is no
  network" as the same `TypeError` on purpose. And the *premise* is tested
  against a second origin rather than simulated: `localhost` and `127.0.0.1`
  are the same server and two different origins, and the suites' own static
  server sends no CORS header, so the suite can show a real browser refusing a
  real cross-origin fetch, and then show the same picture loading fine as a
  plain `<img>` and poisoning a canvas it is drawn on. That is the hazard the
  page is built to avoid, proved rather than asserted, and it is what would
  start failing if the reasoning behind the page ever went out of date.

  Both of those deliberate failures are console errors the page is right to
  log, so each is taken off the error list where it is caused, with a check
  saying whose it was — including one that asserts the browser *did* log the
  refusal, since that log is the evidence the refusal was real.

  Seventeen deliberate breakages went through the page afterwards, and three
  of them earned their keep. Drawing the block of words from the top of the
  canvas instead of the middle was noticed by exactly one check and only by
  luck — the ink was still inside the margin, so only the bound nearest the
  top complained — so centring is now stated outright, on a square canvas and
  on a wide one, with a tolerance that scales with the type rather than a flat
  number, because the ink is only ever centred to within its own side
  bearings. Taking the width test out of the fitter was noticed by *nothing*,
  and should not have been: the wrap it is checking has already made it true,
  so it is a second guard and the suite now says so instead of pretending to
  cover it. And the one that mattered most was the easiest to write — pointing
  an `<img>` at the CDN instead of fetching the bytes — which did not fail a
  check so much as detonate: `Tainted canvases may not be exported`, from
  inside the save, which is precisely the bug the page is shaped to avoid.

- **`test-orb.mjs`** — the Frutiger orb, where every claim the page makes is
  about compositing and none of it can be seen in the plan that produced it.
  The six drawing steps are read back off the canvas: the base colour where
  neither white layer reaches, the reflection against the same orb with the
  reflection turned off, the bloom the same way, and the gradient mask as the
  difference between the top of the ellipse and the bottom of it.

  Two of the checks are arithmetic rather than comparison, and they are the
  ones worth copying. The orb is composited as a single layer, so at half
  opacity every pixel inside it must be exactly halfway between the opaque
  orb and the background — measured at three places at once, so that fading
  the layers one at a time (which looks perfectly plausible on screen) comes
  out as the wrong number rather than as a matter of taste. And a texture is
  cropped to *cover*, so the seam in a two-colour picture has to land where
  covering puts it.

  The deliberate-breakage pass found three things, all of the kind that only
  that pass finds. The clip checks caught the right breakages for the wrong
  reasons: both white layers were leaking past the orb in the same place, so
  an unclipped *highlight* failed the check with *bloom* in its name while
  the highlight's own check passed. They now turn the other layer off, so a
  failure names the clip that went. And the cover check was a tautology: the
  seam in the test picture was in the middle of it, which is a fixed point of
  both mappings — squashing the picture to fit moved nothing, and the check
  passed. The seam is off centre now, where cover puts it at 875 and a squash
  would put it at 687.

  The third was a hole rather than a mistake. The page's whole claim about
  sizes is that every measurement is a share of the orb, so one set of
  settings is the same orb at 512 pixels and at 4000 — and making the bloom's
  blur a fixed number of pixels instead passed all fifty-eight checks there
  were. What catches it now draws the same settings four times apart in size,
  scales both canvases down to the same small square and compares them pixel
  for pixel. The blurs have to be turned well up for it: at the seven per
  cent the page opens on, the bloom is nearly sharp at any size and a blur
  fixed in pixels is invisible either way, which is a check that would have
  passed on a broken page. At forty per cent the honest pair is 0.38 levels
  apart and the broken one 2.89, with a null measurement beside it.

  The colour wells are the picker page's square-and-strip, folded away, and
  they brought two more of these. Folded has to mean *not on screen*: the
  first version was folded in the script and wide open on screen, because a
  `display` on the class beats the `hidden` attribute, so the check asks
  Playwright whether the body is visible rather than whether the attribute
  is there. And the knobs have to remember where they were when the colour
  they make has no opinion — black is every hue at once — so the suite drags
  to the bottom of the square and then asks the hue knob where it is.

  What is not checked here: whether it looks like 2006. The two caps on the
  canvas size are reached by typing into the number box rather than through
  the hook, because the hook refuses at the page's own stated limit and a
  number input refuses nothing — without that they are code nothing can
  reach. And nothing covers the picker skipping its canvases while folded:
  that early return is an economy rather than a rule, since unfolding
  repaints from scratch, and taking it out leaves every check passing.

- **`test-noise*.mjs`, `test-breath.mjs`** — the noise machine's nine lanes.
  Loop seams measured as a sample step against the signal's own typical step,
  isochronic envelopes against the formula they claim to implement, breath
  envelopes against the figures in the research the presets came from.
- **`test-cards.mjs`** — the card drawer. Checks each deck is the size it
  should be and that a whole deck deals every card once and none of them
  twice, that a face card is worth what the boxes under the table say, that a
  deck written by hand is read the way the page claims to read it, and that a
  spread fills its places in order — including one loaded from a JSON file
  with rubbish in it, which has to come back with the rubbish left out. Then
  the deal: a card finishes in the place the arrangement gave it to the
  millimetre, the cards leave the deck one at a time and land one at a time
  rather than all at once, and each one leaves face down and arrives face up.
  The three arrangements are checked against what they claim — a line is one
  row in the order drawn, three rows divide as 1-1-1, 1-2-1, 1-3-1, 2-3-2,
  2-4-2, 3-3-3 with the present widest, and a ring is a circle rather than an
  oval, evenly spaced, each card turned to face out of it. The colours are
  read off the deck rather than off the screen: hearts red, spades black,
  tarot suits following the suits they are, each Uno colour the colour it
  says, a major arcanum with no colour of its own.
- **`test-cli.mjs`** — the command line in [`cli/`](../cli/), run as a
  subprocess the way a person runs it. The picture it reads is painted here in
  flat bands of known width, so a palette's shares are arithmetic rather than
  opinion, and the colour readings, the contrast gradings, the gradient CSS
  and the nearest thread are all checked against known answers. Then the half
  that is the point of the arrangement: it opens `color-picker.html` in a
  browser, types into the hex field and presses *Build a palette from this*,
  and holds what the page shows against what the command printed. A command
  line that grew colour maths of its own would pass everything above and fail
  that. What goes wrong is checked too — a colour the page cannot read, a
  pixel off the edge of the picture, a chart that does not exist and a page
  with no command line yet each exit non-zero with a sentence.

  `image-compressor` is the second tool in it and the first that writes a
  file, so its half ends in a stronger version of the same idea: the page is
  driven by hand through its real format box, its real sliders and its real
  Save button, and the downloaded file is compared *byte for byte* with what
  `--out` wrote at the same three settings. Two files rather than two readings
  of a number. It also pins the thing the page does quietly — the cap slider
  moves in forties from 240, so `--max 300` is not a size that page can be
  asked for, and the command line has to report the 320 it got rather than the
  300 it was given.

  `playlist-to-audio` is the third, and the one whose answer is neither a
  reading nor a file but a command somebody is going to paste into a terminal,
  so the thirteen arguments of the bare command are written out here and
  compared one at a time. Then the page is opened, a playlist is typed into
  it, **nothing else is touched**, and what it shows is held against what
  `playlist-to-audio <url>` printed — which is the check the whole arrangement
  rests on, because the bare command is defined as the page as it opens and
  for a while the page as it opened was lying about itself. Then eight
  controls are moved by hand and compared against the same eight as flags, and
  the annotation table on screen against what `--why` prints. One more holds
  the eight box names in `cli/tools/playlist-to-audio.mjs` — which has to name
  them to print `--help` without launching a browser, and is the only place in
  `cli/` where something a page knows is written down twice — against the
  eight the page reports, the same way round.

  `uncrop` adds a batch: a folder of three pictures of different shapes, with
  a text file and an earlier output lying among them, run with
  `--left 15%h`, and every file checked by its `IHDR` against fifteen per
  cent of its own height; one of them run on its own has to be the batch's
  file byte for byte, and the same picture driven through the page by hand
  &mdash; `15%h` typed into the real Add-left field &mdash; has to be that
  file again. A broken picture in the middle of a batch is named and the rest
  still written. The kept browser profile is checked through `drive` itself:
  something put in uncrop's weight store by one run has to be there for the
  next, on the same origin, and not in a fresh profile.
- **`test-uncrop.mjs`** — the outpainter, without ever fetching a model.
  The model path runs against a stand-in session, and since the batch and
  the GPU fallback both go through `sessionFor`, the later sections stub
  `ort.InferenceSession.create` instead and put a few bytes in the page's
  own weight store, so the real creation code runs and nothing is fetched
  (a request to Hugging Face or jsDelivr fails the check). A batch of three
  is run through *Uncrop all*, the zip it saves is read in Node &mdash; a
  stored zip needs no decoder &mdash; and the session is checked to have been
  created once for the lot. A GPU that fails part way through a run is
  staged with the error a GTX 1070 Ti really threw, and the run has to finish
  on the CPU, say so, and keep the model off the GPU afterwards; the null, a
  GPU that works, has to stay on it. The feather check moved from the mirror
  to the stubbed model, because under a mirror the fill beneath the
  picture's edge is the picture's edge and the blend changes nothing &mdash;
  that check passed on a software canvas by rounding and failed on a GPU one.
- **`test-dice.mjs`** — the dice roller, where the claim worth checking is that
  the die on the table is showing what the page says was rolled. It reads each
  die's quaternion back out and works out which labelled face is pointing at
  the ceiling, for every solid the page builds: the Platonic ones, the
  trapezohedra, the bipyramids, the doubled solids an odd number of sides gets,
  and the twenty that stands in for a d100. Two checks are there because the
  throw used to be steered: that the last turn a die makes is a degree or two
  rather than a snap onto the face it was told to show, and that a number
  painted on a face comes round with the die when it turns rather than staying
  upright for the camera. Then the arithmetic — three hundred rolls of a d6
  against the range and every face of it, a simulated twenty thousand against
  the mean and the sixths it should land on.
- **`test-applets.mjs`** — the bookmarklets page and the bookmarklet on it.
  Half of it is the page: that the drag button holds exactly the source
  printed under it, that a click on it does not run the thing here, and that
  no source contains `</script>` or touches `innerHTML`. The other half runs
  the applet. A bookmarklet that compiles is not a bookmarklet that works, so
  the suite serves its own YouTube watch page — a transcript, three comments,
  player metadata, nothing else — fulfils the request for `youtube.com`
  locally, runs the exported bookmarklet against it, catches the download and
  reads the Markdown: every cue sorted by time rather than by the order it sat
  in the page, every comment with the likes the page displayed, and the export
  notes saying what it could not vouch for.
- **`games/test-approach.mjs`** — the air traffic one, where nearly every
  rule is about the middle of a run rather than the end of it. It drags a
  route with a real pointer and flies the aircraft down it; puts one exactly
  over a threshold and turns it a degree at a time to find where the heading
  tolerance stops; watches every aircraft every step and fails if one ever
  turns faster than it is allowed to; holds one in a tight circle and sends
  another into it to prove two touching ends the shift, and that they light
  up before they do. The one worth the most is the fairness check: an arrival
  is only accepted if nothing comes near it for eleven seconds, so the suite
  plays all three fields on twenty-five seeds each with nobody at the console
  and fails if anything hits anything. An earlier version of that guard
  sampled every half second, which is not often enough for two darts closing
  head-on, and let a pair through that collided nine seconds into a shift the
  player had not touched.
- **`games/test-festoon.mjs`** — the hanging lights. Two rules carry the game
  and both are about an instant rather than a state, so most of the suite sets
  a knock up on purpose and reads what came out: the faster bulb painting the
  slower under Catch and the slower painting the faster under Settle, two
  bulbs arriving together settling nothing, Blend walking both of them one
  step round the wheel and taking the short way round, a borrowed colour under
  Fade going home after its seven seconds. Setting a knock up turned out to be
  the hard part and took three goes. Moving a bulb where it is wanted hauls on
  the flex it hangs from and the solver hauls back on the same step: put two
  together loosely and they are pulled out of contact before the page looks at
  them, put them together tightly and the solver's kick decides which was
  faster rather than the speed the test asked for. So nothing is moved — the
  two that already hang closest are picked, one is given a speed toward the
  other, and the page is stepped until they meet on their own.
  The check worth the most is *a lean is not a knock*. Colour was first
  settled every frame a pair was in contact, which sounds like the same rule
  and is not: parting two bulbs is a shove, and a shove leaves them travelling
  at nearly the same speed, so a pair leaning on each other could never settle
  anything, colour stopped spreading after the first pass of the hand, and no
  festoon above the first could be finished. The suite holds two bulbs
  together for half a second, hands one of them a decisive speed, and fails if
  anything changes colour; then parts them and fails if the next knock does
  not count. The same bug in miniature was still in the page a day later —
  colour was being judged on the speeds *after* the two had been shoved apart
  rather than on arrival — and these are what found it.
  Glass is checked as a ladder rather than two numbers, because what a bulb is
  going when it arrives is not what it was handed: it asks whether there is a
  speed below which nothing ever breaks and above which everything does, and
  whether the game crosses it once. Then the goals, which are not numbers
  anybody chose: a hand that only stirs plays each festoon eighteen times, and
  each goal sits one above the middle of what that reaches, so the suite fails
  if a blind hand can never get there and fails again if an ordinary run of
  one already does. A hand that chased the odd bulb out instead of stirring
  was tried and is worse on all four, which is why the stirring one is the
  yardstick.
- **`games/test-matryoshka.mjs`** — the nesting-doll noughts and crosses.
  Every position it can reach by playing is reached by playing: dolls go down
  with two clicks, get dragged from square to square with real pointer
  movement, and go down again from the keyboard with no pointer involved at
  all. What is read back afterwards is the board, the canvas and the words on
  screen. The two sections that matter are the uncovering and the ladder.
  Uncovering is the rule the game turns on — a move that reveals the other
  side's third square loses there and then, and one that completes both rows
  goes to whoever made it — and both are played out rather than asserted of a
  function. The ladder duels the three strengths against each other six games
  each, both ways round, because moving first is worth a great deal here and a
  ladder that only holds for whoever opens is not one. That is what found the
  search throwing its best answer away: an iteration that ran out of node
  budget part way through was overwriting the good result from the depth
  below, and the strongest setting was losing three games in eight to a search
  one ply deep. Also checked: that a stack is strictly increasing at every
  frame of a slide and not only once it has landed, that the page never plays
  an illegal move over four games, and that two equal searches always finish —
  there is no draw in this game, so a pair that would not commit would shuffle
  for ever.

- **`test-docv.mjs`** also carries the ebook readers, and every book it
  opens is built in the suite rather than carried in: a ZIP written with its
  own central directory because that is the end the page reads from, a
  FictionBook with its pictures base64 at the foot of it, a comic, and a
  PalmDB whose records are squeezed with a PalmDOC compressor written
  alongside — which matters, because a compressor that only emitted literals
  would never put the decompressor's back-references through their paces.
  Building them is also the only way to have the awkward ones: a book with
  DRM set in its header, one marked as HUFF/CDIC, a cover that is an SVG
  wrapping a picture, a chapter with a `<script>` in it, and an EPUB under a
  name that says nothing so the sniffing has to work off the `mimetype`
  entry the format puts first for exactly that purpose. What is read back is
  the page: the chapter list, the text on screen, whether a picture actually
  decoded to the size it should be, and what became of the links.

  The HUFF/CDIC book is the one that needed care. Nothing but Amazon's own
  tools writes that format, so there is no specimen to carry in and the suite
  has to build the Huffman table itself — which raises the obvious worry that
  an encoder and a decoder written from one reading of a format agree with
  each other and prove nothing. So the fixture was checked against an outside
  implementation of the algorithm before the page was ever asked about it,
  and that is what turned up the two things that were wrong: the HUFF header
  is 0x18 long rather than the 16 its four fields take, and its table of code
  lengths begins at one rather than nought. The check was run again on the
  fixture the suite itself builds, so what is committed is known to be a real
  HUFF/CDIC file and not merely one this page likes.

- **`games/test-sieve.mjs`** — the hidden-word game. Three parts carry it.
  The marking, because a letter appearing twice is where this shape of game
  is usually wrong and wrong in a way that looks right: a table of pairs
  worked out by hand, and then the property that table is an instance of,
  swept over several thousand real pairs — no guess is ever told a letter is
  in the word more often than it is, and a word marked against itself is
  right all the way along. The board, because the state being correct is not
  the claim: the tiles are read out of the DOM with their states, their
  labels and the computed style of both the fill and the marker, after real
  typing, and the colour-blind switch is checked by reading what the three
  states actually compute to with the colour off. And a solver, which keeps
  every word still consistent with every mark so far and guesses from what is
  left; if a mark ever lied the true answer would be filtered away and the
  solver would run out, so finishing every game at every length is the
  strongest statement available that the marks are honest. It also measures
  what each length costs, which is how the page comes to say that a
  three-letter word is harder than a ten-letter one — about seven guesses
  against under three — rather than leaving somebody to find that out by
  losing.

- **`games/test-gridlock.mjs`** — the traffic game. Drawing is done with real
  pointer drags and checked as road: one-way the way it was dragged, two-way
  only after a drag back over it, refused into a blob that makes cars or out
  of one that takes them, and stopped dead by the budget. The rest is the run,
  stepped a sixtieth at a time with the board watched as it goes — a junction
  never holding more than one car whichever way it came, a two-way street
  holding one each way, no car ever entering a junction on somebody else's
  green, every car at a stop sign having actually stopped first, two cars on a
  roundabout at once. Then the levels. Each is wired by a deliberately stupid
  router to prove it can be wired inside its budget at all, and the three that
  exist to teach a piece are played through twice, once without it and once
  with: a level the bare run wins teaches nothing, so the suite fails if one
  does. The gridlock itself is caught the way a player meets it — lights on a
  junction three busy roads meet at, which seizes — and the banner's ring is
  checked car by car for a car still moving.
- **`test-palette.mjs`** — the colour picker's palette builder. Every image in
  it is painted by the suite in flat bands of known colour and known width, so
  the right answer is arithmetic rather than opinion: a band that is three
  tenths of the picture has to come back as three tenths of it. It checks that
  two shades a hair apart come back as one colour carrying both their
  coverage, that no two colours in a palette the page sized itself are close
  enough to be called the same colour, that the automatic count aims at five
  and moves off it only when the picture says so, and that a count asked for
  still returns colours that are in the picture rather than averages of ones
  that are not. The OKLab arithmetic it measures distances with is written out
  again in the suite rather than read off the page, so a mistake in the page
  cannot agree with itself.
- **`test-upscale.mjs`** — the image upscaler, where the claim worth checking
  is that the picture coming out is *sharper* than the same picture stretched
  rather than merely bigger. It draws a figure of bars and a disc, shrinks it
  by four, hands that over, and measures both the model's answer and the
  browser's own stretch against the original they both came from — a model
  that had quietly failed to load would come out level with the stretch. Then
  the tiling, which is the bug in an upscaler that everybody sees: the models
  take a fixed 64 px patch, so anything wider is walked in overlapping tiles,
  and a blend a hair out leaves a grid down the picture. A dead-straight ramp
  goes in, and the second difference along the middle row comes out, which
  puts a number on the kink at a tile join against the kinks everywhere else.
  The rest is what a size control is easy to get wrong in — 2× and 8× to the
  pixel, a target size that keeps its proportions, a reduction that runs no
  model at all, a size past the sixteen-megapixel ceiling that starts nothing
  and says why — and one check for a state bug rather than a picture: asking
  for the quality model while the fast one is still going has to hand the GPU
  over, because both run through the same worker and the second would
  otherwise orphan the first. Every picture in it is a few dozen pixels
  across, because a container has a software rasteriser where a GPU should be
  and each tile costs seconds there.
- **`test-imgc.mjs`** — the image compressor, where the tally adding up is the
  least of it. The page promises four things it could stop doing without any
  label on screen changing: that a lower quality is a smaller *file* and not
  just a smaller number beside a slider, that the cap on the longest side
  never enlarges anything, that a JPEG — which has no alpha — comes back with
  white where the transparency was rather than the black a canvas would
  otherwise give it, and that the EXIF block does not survive the trip. So
  almost every check here opens the saved file again, and opens it by handing
  it back to the page, which is the only image decoder in the repository; only
  the first few bytes are ever read in node, and only to catch a WebP wearing
  a `.jpg` name.

  A fifth came out of writing the first four. The page used to report a failed
  encode in red and then leave everything else exactly as it was &mdash; the
  previous run's tally, the previous picture under the seam, and a Save button
  that handed that file over and replaced the complaint with "Saved". Past
  about 268 megapixels a canvas is handed over as normal, paints nothing at
  all and returns null from `toBlob` without a word, so a large scan took that
  path. The page now drops what it was holding and turns Save off, and the
  suite injects the failure by replacing `toBlob` rather than carrying a
  gigabyte of fixture &mdash; then checks the page comes *back* when the
  encoder works again, since a page that went quiet for good would be the
  worse bug. The ceiling that avoids the failure is capped at 16383 rather
  than 16384, which is WebP's own limit: its dimensions live in fourteen bits,
  and a column past that is dropped silently, so the round number would have
  made the tally disagree with the file by a pixel.

  The EXIF one is the page's privacy claim and the one thing on it a reader
  cannot check by looking, so the fixture is built in the suite: a picture the
  browser encodes, with an APP1 block spliced in after the SOI carrying an
  orientation flag and a marker string standing in for the camera, the
  timestamp and the coordinates. A photograph with real EXIF in it would be
  somebody's photograph. The check is that the marker is nowhere in what came
  out &mdash; paired with one that it was in what went in, so the detector is
  known to work &mdash; and the orientation rides along to answer the other
  half, that a picture stored on its side comes out the way the page showed
  it, in the size reported and in the saved pixels both.

  Every one of these passed the first time it was run, which is the point at
  which this repository has learned to be suspicious, so the page was broken
  on purpose instead &mdash; eleven ways across two rounds, the second round
  aimed at the fix above. Nine were caught by exactly the check that should
  catch them, including the original stale-output bug, which five checks now
  stand on. The two that were not are written up beside the checks that cannot
  see them, because a limit recorded is worth more than a limit implied:
  taking away the argument that asks the decoder to read the EXIF orientation
  changes nothing, Chromium reading it by default now, so that check is about
  the end-to-end behaviour rather than the flag; and the proportional shrink
  that keeps an oversized picture in proportion is guarded a second time by a
  plain clamp on each side, so removing either alone still comes out right.
  The area ceiling cannot be staged at all &mdash; a source over 268
  megapixels is a gigabyte of fixture and a canvas no browser will paint &mdash;
  so the injected `toBlob` failure covers its consequence instead.

  One check exists only because of that exercise. The page will not enlarge a
  picture, and nothing could make it: the slider's ceiling is the picture
  itself, so the clamp underneath is never asked to refuse anything. The suite
  lifts the ceiling to get at it. Without that the clamp could be deleted and
  nothing here would notice.
- **`test-playlist.mjs`** — the `yt-dlp` command builder, which produces no
  file and no sound, so every check reads the command out of the `<pre>` a
  person copies rather than out of a function. Each of the eight option boxes
  is unticked in turn and the whole argument list compared before and after,
  because a box wired to the wrong flag passes a check that only looks at its
  own flag; the top tier is checked for *not* naming an audio quality, which
  is its entire promise, since naming one is what forces the re-encode it
  exists to avoid; the four shapes of playlist link all have to come out
  canonicalised; and the size estimate is checked against the multiplication
  twice over — against the bitrates the page claims, and against the rate
  printed in each row, which is worked out separately from the figure beside
  it and so can be right while that is wrong.

  The first check in it is the bug the suite was written for. `tier` was set
  to `"mp3"`, which is none of the three `data-tier` names, so the page opened
  with Balanced lit up and the *Smallest file* command underneath it: 6 kbps
  Opus, mono, speech mode, under a card that says it buys playback on anything
  with a headphone jack. Nothing on screen disagreed with anything else on
  screen, which is why it survived.

  Twenty-two deliberate breakages went in across two rounds and four were not
  noticed, which is the only reason this suite is worth anything. Loosening
  the bare-id pattern so that any word at all became a playlist id went
  straight past it — nothing here had ever typed plain text into the field.
  The length field's second branch, the one that reads a three-digit minute
  count, had never been reached, because `4:00` and `1:04:00` both match the
  first. The top tier's rate label and its size are worked out separately and
  only the label was being read, so a mutation that changed just the figure
  left `1411 kbps` sitting next to a size worked out at 160. And the *Wrap
  lines* button turned out to have the same bug as the tier: it offered to
  wrap a command that was already wrapped, which no check could see because
  only one of its two states was ever read.

  One thing written down because the obvious fixture for it is wrong. The
  readout's "Not a URL yet." is nearly unreachable in a browser: Chromium's
  URL parser percent-encodes the spaces in `the one with the horses` and hands
  back a hostname, so the page calls that a host that is not YouTube. Node's
  parser throws on the same string — so a check written against the parser in
  the suite rather than the one in the tab would have been testing a URL
  parser nobody here uses. A scheme with no host at all is what gets there.
- **`test-pdfb.mjs`** — saves a PDF, reloads it through pdf.js, and reads the
  text back out, which is the only way to prove a copied page stayed a page
  rather than becoming a picture of one.
- **`test-pdfocr.mjs`** — the same idea one step further. It builds its own
  scans — a canvas of text embedded as a JPEG, with no text layer anywhere in
  the file — reads them, saves the searchable PDF, reloads that through pdf.js
  and checks not only that the words extract but that they land where the
  words were printed, to within a few points. The turned pages are the reason
  it is worth the trouble: a document with a `/Rotate` of 90, 180 and 270 on
  three pages has to come back with its text in the same place it would be if
  nothing were turned. It also checks that a page which already had text is
  left alone, and walks a hundred-and-forty-page document to prove the range
  box and the page-at-a-time reading hold up over a long one.
- **`test-stopwatch.mjs`, `test-countdown.mjs`** — the two clocks. What is
  checked is the arithmetic a clock is easy to get wrong in: a stopwatch cuts
  hundredths rather than rounding them, a countdown rounds up and an overrun
  rounds down, lap times add up to splits, and the reading is the wall clock's
  answer rather than a count of frames — measured against `Date.now()` on the
  node side. Both are reloaded mid-run, because a reload that stops the clock
  is the bug a person notices first.
- **`test-lined.mjs`** — the lined paper, which is three drawings of one
  ruling and so is almost all measured off pixels. The stylesheet goes onto a
  bare element at 1:1, the SVG is rasterised beside it at the same size, and
  the two pictures are held against each other row by row, column by column
  and by how much ink is on them. That comparison is the only reason anybody
  knew the SVG was a line short at the top edge and half a line-width off
  everywhere else: the page looked right, the tally looked right, and the
  saved file quietly disagreed with both by one. The cause was a length
  computed the long way round through `sin(180°)`, which comes to
  210.000000000000009 mm on a 210 mm sheet and pushes the first rule off the
  edge.

  Two things in the measuring were learnt the hard way and are worth copying.
  The paper's colour is the commonest colour on the sheet rather than a
  sample taken somewhere that looked blank — at 5 mm spacing the spot picked
  landed *on a rule*, so every rule read as paper and every gap read as ink,
  and the suite cheerfully reported half as many lines twice as far apart.
  And a millimetre is not a whole number of pixels, so the outermost row and
  column of a 148 mm sheet are part paper and part the page behind them: one
  pixel of border, trimmed, or every blank sheet has a line down the edge of
  it.

  Two thresholds, because a rule is three quarters of a row inked and a line
  of dots or dashes is a twelfth. The second is what tells a dashed middle
  from a solid one on handwriting paper, and it is the only way to measure a
  dot grid's pitch at all — a grid spaced wrong one way passes everything
  else on the page.

  The one it did not have, until somebody looked at it: every check in it
  used a heavier line than the page opens with, because a heavier line is
  easier to measure, and so none of them noticed that a quarter-millimetre
  rule — 0.945 of a pixel on an ordinary screen — was being dropped five
  times in thirty. A repeating gradient left to size itself is rasterised in
  one go across the whole element and point-sampled, so the paper came out
  with the ruling worn off in bands; sized to one period and repeated, every
  line is there. There is now a block at the default weight, at one device
  pixel to the CSS pixel, that asks both that the lines are all drawn and
  that the gaps between them are all the same — the second is what the bug
  breaks loudest, 27 px then 53 then 27.

  The named ruled sizes and the margin line's side are checked the same way
  round: not that a select changed, but that the paper came out 8.73 mm
  apart when the box said wide, and that a right-hand margin lands the same
  distance in from the right edge of a 210 mm sheet (read off the SVG) and
  from the right edge of a 1280 px window (read off the screen). Those are
  two different distances from the left, which is the whole point of
  measuring from the edge, and a check that looked at either one alone would
  pass on a page that only got that one right.

  Then the settings, which are behind a gear and not on the paper: that it
  opens shut, that the gear works both ways, that Escape and a press on the
  paper close it, that the focus goes in and comes back, and that the gear
  is never buried under the panel it opened — read off `elementFromPoint`
  rather than off the z-indexes, since what matters is whether a press lands
  on it.

  And then it prints, because that is what a sheet of paper is for and
  nothing else stands in for it. `page.pdf` with `preferCSSPageSize`, then
  `pdfinfo` for the paper and `pdftoppm` to put the printed page back
  through the same measuring — one page, the size the `@page` rule claimed,
  and the rules really 10 mm apart on it. A sheet left scaled on its way to
  the printer comes out with nothing on it at all, and only this notices.
  Both tools are looked for and the block stands down when they are not
  there, the way `test-cli.mjs` does.

- **`test-ruler.mjs`** — the true-size rule, where everything rests on one
  number: how many of the page's pixels go to the inch. So the ticks are read
  back off the canvas rather than out of the plan that drew them — a plan
  that is right and a drawing half a millimetre out is exactly the bug this
  page would have, and reading the plan back would not see it. Ten
  centimetres at 96 px to the inch is 377.95 px and the page is not allowed
  to disagree, the ranks have to be a hierarchy on the glass as well as in
  the data, and the dial's arm has to be drawn on the side the convention
  says — a sign error there mirrors every reading off it.

  The rule turns to any angle, which is the same rule drawn in its own
  turned frame rather than a second rule: a mark is how far along *it* the
  pointer was, and at forty-five degrees that is neither of the two numbers
  the pointer arrived with. Its checks drag the knob and the slide grip
  rather than setting the angle in a box, and what they assert of the knob
  is that it follows the hand — the knob sits half a band's depth off the
  axis, so the rule itself ends a few degrees shy of where the pointer is,
  and should.

  Four of this suite's checks have been passing for the wrong reason at one
  time or another, which is the lesson in *Prove every check can fail* four
  times over. The tick-depth check
  read the lowest lit pixel in a column, which is the *figure* under the
  tick, so it stayed green with the ranks deliberately collapsed; it now
  measures the run of pixels from the measuring edge and stops at the first
  gap. The fraction check asked for `3 5/16` back, which is already in its
  lowest terms and so never exercised the reduction at all; there is a second
  mark at three and a half inches now, which has to come back as a half and
  not as eight sixteenths.

  The third and fourth came from the one bug here a person reported rather
  than a check caught: the calibration outline sat beside the slider as a
  flex item whose width was the number the slider set, so the track narrowed
  as the outline grew, the same pointer position then meant a bigger number,
  and that grew the outline again — twelve pixels of travel went from six
  pixels-to-the-inch to seventy-six, which reads as a slider snapping back
  and forth under your hand. The check written for it dragged a fixed number
  of pixels from the track's left edge and asserted the steps were even;
  with the bug put back, the drag missed the collapsed track altogether,
  moved nothing, and six steps of zero are perfectly even. It now drags
  across a fraction of whatever width the track has, asks whether the scale
  moved at all before asking whether it moved evenly, and watches the
  track's own width as it goes — a control may not be sized by the thing it
  controls. Its neighbour read `.width` off an outline that is taken down
  when it would be wider than the window, so under half the breakages it
  threw a null and took the rest of the suite down with it rather than
  failing.

  Deliberately breaking the page twenty-odd ways is what found those, and it
  also found a real bug on the page: focusing the canvas scrolled it out
  from under the pointer between the press and the handler reading where
  the press was.

  What it cannot check is whether the scale is *true*. Nothing in a headless
  browser can hold a bank card against the glass, so the suite checks that
  the page draws what its own scale claims and that the claim follows the
  arithmetic — a person with a real rule is the only check on the last step.
  The device-pixel snapping is nearly as awkward: at a ratio of 1 it is the
  same arithmetic as snapping to the page's own pixels, so the one check that
  can tell them apart runs in a second context at a ratio of 2, which is also
  where the division that makes a zoom harmless is checked.
- **`test-discord.mjs`** — the Discord compressor, and the suite where the
  *prove every check can fail* step paid for itself three times over.

  Everything is read back off the file that came out rather than off the
  figure the page printed: the WebMs go into a `<video>` and into ffprobe,
  the pictures are decoded again and measured, the sound is decoded and its
  loudest frequency read off a Goertzel pass, the zip is handed to
  `unzip.html` — the repo's own zip reader, so there is not a second one
  here to drift from it — and the split parts are concatenated and compared
  byte for byte with what went in.

  Its fixtures are nearly all drawn: a PNG and a WAV and two bags of bytes
  out of Node, two animated GIFs out of the vendored gifenc (one that looks
  like a GIF, one that is flickering static), and a video *with sound* out of
  MediaRecorder in the browser — which is a different encoder from the
  WebCodecs the page uses, so the fixture is not the page marking its own
  homework. The one committed fixture is `clip.webm`, which was already here.

  It also carries the shape of a browser nobody here can run. The page
  shipped offering VP9, VP8 and AV1 and said *no video encoder* on every
  iPhone, because Safari's encoder writes H.264 and nothing this page could
  put it in. Safari cannot be run in this container and the sites that
  document it are outside the network policy, so the suite builds the
  browser instead: `addInitScript` swaps `VideoEncoder.isConfigSupported`
  for one that says yes to `avc1` alone, does the same for AAC, and deletes
  `ImageDecoder`. Every decision the page makes off the back of that is
  checked — the codec offered, the container that follows it, what it says
  about sound and about an animation whose frames it cannot read — and the
  encode itself is not, because there is no H.264 encoder here to do it
  with. That boundary is written where the checks are rather than left to be
  assumed. The same trick covers the other ways a browser can be missing a
  piece: no WebCodecs, an encoder that refuses everything, no `AudioEncoder`,
  no `CompressionStream`.

  The other half of "it does not work on my phone" is Firefox, and it is a
  different problem: not an encoder that writes other codecs but no
  WebCodecs encoder at all. That fallback — play the clip, record the
  canvas — *can* be run here for real, because Chromium has MediaRecorder
  too: take `VideoEncoder` away and what is left is the path Firefox gets,
  encoder and all. So the recorded video is checked the way the encoded one
  is, by reading the file back: ffprobe for the picture, and the sound
  decoded and its pitch read off a Goertzel pass, because a WebAudio tap
  wired wrong gives a file with an audio track full of silence.

  Eleven deliberate breakages went through the page. Eight were caught. Of
  the three that were not, two were the suite's fault and are written up
  beside the checks that now catch them: a downmix that threw away the right
  channel passed a check that held 660 Hz against a frequency with nothing at
  it rather than against the 440 beside it, and an off-by-an-epsilon in the
  animation's frame keeping hid behind a fixture whose GIF delays were all
  the same. Chasing the second one found a real bug underneath: *Keep*
  meant "a grid at the average frame rate", which for a GIF with uneven
  delays is a rate no frame actually has, and it was quietly dropping a third
  of the animation. The third breakage changed nothing because the behaviour
  has a second guard behind it, and the foot of the file says so rather than
  claiming coverage that is not there.
- **`test-poster.mjs`** — the poster slicer, and the suite that checks
  *where the picture landed* rather than that a PDF came out.

  The fixture is a two-dimensional ramp, red rising left to right and green
  top to bottom, so every point on the poster has a colour that says where
  it came from. The PDF is rendered back with `pdftoppm` — to PPM, which is
  a header and then the bytes, so nothing here could decode it differently
  from the thing that wrote it — and every sheet is sampled at three places
  and the colour held against what the painter put at that spot. A crop off
  by a tile, a grid read down instead of across, a y axis the wrong way up
  and a sheet cropped from the left edge every time all come out as a wrong
  colour. Four of the nine deliberate breakages were caught by that one
  check and nothing else.

  It also checks the thing the page is really for: that a sheet carries
  exactly the dots of the picture that fall on it, 500 of them where 1500
  are spread over three sheets, neither invented nor thrown away.
- **`test-caps*.mjs`** — the caption fetcher's route ladder, against
  `stubs/stub-yt.py`, which stands in for both a CORS relay and YouTube behind
  it so the whole path can be walked with neither reachable.
- **`checks/`** — repo-wide rather than per-page, and read-only by design:
  `audit.mjs` opens every page and lists text that starts lower-case where a
  name or a heading belongs, `survey.py` dumps every piece of visible text in
  the repo so a wording change can be eyeballed in one go. Neither edits
  anything. Earlier sessions had scripts here that applied their findings
  automatically; they are gone, because their rules went stale and the first
  thing they did on being run again was capitalise every `placeholder="none"`
  in the repo.

## Fixtures, and the ones that are missing

`docs/`, `caps/`, `dragons/`, `pdflib/`, `clip.webm`, `sample.pdf` and
`text.pdf` are all synthetic — generated for the test, carrying nobody's
content. They are copied into the scratch directory, fresh for each suite, so
a suite's `WORK + "/docs/alpha.pdf"` reads the fixture and its
`WORK + "/shot.png"` writes somewhere git ignores. Copied rather than linked
because linking was tried first and was wrong: `test-pdfb` saves its output as
`text.pdf`, which went through the link and replaced the fixture
`test-ati-file` reads, in the working tree, for good. A new fixture has to be
named in `FIXTURES` in `lib/env.mjs` or it will not be there to read.

Not everything needs to be one. `test-pdfocr.mjs` builds its scans in the
browser when it runs — a picture of a page is a hundred kilobytes and nobody
needs to keep one in a repository — which is worth copying for anything a
suite can draw for itself.

Two suites are not runnable as checked out. `test-quiz.mjs` and
`test-quiz2.mjs` were written against a personal 5,000-card Anki collection,
and `anki/check.mjs` against the same deck's `collection.anki2`. Somebody's
flashcards are not repository material, so they are not here. Those suites
call `need()` and stand down with a `SKIP` line rather than a stack trace;
drop an `.anki2` and an `.apkg` of your own into `tests/anki/` and they run.
`anki/sqlite.mjs` is a general-purpose SQLite page reader and stands on its
own regardless.

## A passing suite is not a silent page

Several of these were written after a bug reached a person's ears first — the
startup bang on the noise machine, the gust rubber-band on the rain, the
thunder that sounded like it was playing backwards. Each now has a check that
fails if it returns. But the check exists because somebody listened, not
because the suite found it.

*Prove every check can fail* above keeps a suite honest about the behaviour it
set out to cover. Nothing keeps it honest about the behaviour nobody thought
of &mdash; and that is most of what reaches a person first. Run the page.
