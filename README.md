# Étude

*Studies for the Pianoforte — from the music you already love.*

Learn piano by playing **your own** music on **your own** piano. Étude listens
through the microphone, drops a river of lit notes onto the key to press next,
lights the key you actually pressed in red when it was wrong, names the chord
you wanted beside the chord you played, and breaks every piece into phrases
you master one at a time.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

## The screens

Hash routes, no framework, one static page.

| Route | What it is |
|---|---|
| `#/` | Home: pick up where you left off, today's practice ring, streak and ✦ |
| `#/library` | The shelf: three public-domain studies, plus anything you drop in |
| `#/piece/:id` | The plan: the piece split into phrases, stars, locks, where you are |
| `#/play/:id/:phrase` | The stage: the river, the keyboard, the guide, chord want vs played |
| `#/done` | Stars, ✦ earned, next phrase |
| `#/tune` | The listening room: check the mic, set sensitivity, choose the input |
| `#/pitch` | A seven-slide pitch, arrow keys to move. Draft v0 |
| `#/pricing` | Draft tiers to react to, nothing validated |

Light mode is the paper parlour. Night mode (the toggle, top right) is the
dark room the river belongs in. Both are tokens in `src/styles/tokens.css`.

## The room

Behind every screen is a painted English street: mountains and sky far away,
stone cottages with roses and street lamps in the middle, a flower box on the
cobbles up close. Each layer has a day and a night painting, cross-faded by
the theme, with a little parallax from the pointer (`src/ui/scene.ts`). The
paintings are in `public/scenes/`, generated from the prompts in
`public/scenes/PROMPTS.md`; the untouched originals sit in `_raw/`, which is
not committed.

On the stage the piano is a painting too. The book on its music stand is a
canvas over the painted pages (`src/ui/sheet.ts`): the phrase is printed faint,
each note settles into ink with a gold glow as you play it, the note you are on
carries a blue halo, a wrong note flashes the expected one red, and the page
turns when the phrase is done. The river falls over the walnut panel between
the book and the keys. A firefly is the guide; a cat sits on the lid.

To look at any screen at laptop size without the in-app browser pane:

```bash
node tools/shot.mjs "#/play/ode-to-joy/0" shot.png --night --keys ddfg
```

Screenshots of the current build are in `docs/shots/`.

## How a piece is learned

Fun is the feeling of a pattern being learned (Koster), and a pattern has to
be short enough to hold in the head. So:

- A piece is split into **phrases**: at most four bars and at most 24 notes,
  always on bar lines, so a sparse intro gets four bars and a run of
  sixteenths gets one (`src/lesson/phrases.ts`).
- Each phrase has **stages**. With both hands: right hand alone, left hand
  alone, hands together, then in time. One hand: the notes, then in time.
  The untimed stages wait for you at every note. The timed stage counts in
  three beats and the river flows at 70% of the marked tempo
  (`src/lesson/TimedSession.ts`); a note played in its window is a hit, nine
  in ten clears the stage.
- Clearing every stage once **masters** the phrase. The next phrase opens as
  soon as the previous one's notes are under the fingers (its "together" or
  "notes" stage cleared), or at two stars, so nobody waits on the metronome.
- Mastering the last phrase brings the **Finis** screen: the sky full of
  confetti, the completion bar, and the stats for the whole piece.
- Stars, ✦, streak days, minutes, notes played, cleared stages and the last
  phrase are saved in `localStorage` (`src/lesson/progress.ts`). Imported
  scores are saved too, with an id derived from their content, so a reload
  keeps them and "pick up where you left off" goes straight to the next stage.

## Bringing your own music

Drop a **MusicXML** (`.musicxml`, `.mxl`) or **MIDI** (`.mid`) file onto the
shelf and it becomes a lesson. Every notation program exports at least one of
these — MuseScore, Finale, Sibelius, Dorico, Logic, GarageBand.

MusicXML is much the better format, because it carries the two things a
learner needs and MIDI discards: **printed fingering**, and **which hand plays
what** (via staff assignment). From MIDI, hands are inferred — separate tracks
if the file has them, otherwise a split at middle C — and there are no finger
numbers.

The importer handles the parts that are easy to get wrong:

- **Chords** — notes sharing an onset become one step you play together.
- **Ties** — a note tied over is *not* re-asked. You're already holding it.
- **Two staves** — `<backup>`/`<forward>` cursor moves are followed properly,
  so right and left hand line up in real time rather than concatenating.
- **Grace notes** — kept, and ordered just ahead of the note they ornament.
- **Changing divisions**, mid-score tempo marks, and `<alter>` accidentals.

Pick right hand, left hand, or both before you drop the file. Right hand alone
is the right default for anything you're learning for the first time.

### From a picture of sheet music

If all you have is an image, there's an OMR step that turns it into MusicXML.
**It needs a one-time install of ~500MB, which is not checked in:**

```bash
python3 -m venv tools/.venv && tools/.venv/bin/pip install oemer
```

Then:

```bash
npm run omr scores/my-score.png
```

The first real run also downloads ~100MB of models, so budget ~1GB of free
space before starting. `tools/omr.py` tells you what to do if the environment
is missing rather than failing obscurely.

> **Status: unproven.** The wrapper is written and the toolchain verified —
> oemer installs on Python 3.13 and the entry point works — but a full
> recognition run has never completed here, so the quality on real piano
> scores is unmeasured. Treat the section below as expectations, not results.

It wraps [oemer](https://github.com/BreezeWhite/oemer) (end-to-end OMR, ONNX,
no Java needed) and adds two things oemer doesn't: it upscales low-resolution
input, and it prints a summary of what was recognised — measures, note count,
pitch range — so you can tell at a glance whether the result is worth trusting.

Set expectations honestly:

- **Resolution dominates everything.** OMR wants ~300 DPI. A screenshot of a
  score viewer is typically 3–4× too small, and upscaling recovers nothing that
  wasn't captured in the first place.
- **Dense piano writing is the hard case.** Two staves, beamed sixteenths,
  ties across barlines and chords are exactly where recognition degrades.
- **Correct the output in MuseScore before learning from it.** Wrong notes in
  a practice tool are worse than no notes, because you can't tell which ones
  are wrong.

If a real MusicXML or MIDI export of the piece exists anywhere, use that
instead. It is exact, and OMR never will be.

The `tools/.venv` holding the models is ~500MB and gitignored. Recreate with:

```bash
python3 -m venv tools/.venv && tools/.venv/bin/pip install oemer
```

---

## Why this and not Duolingo Music

Duolingo Music exists, and since 2024 they even sell a $249 three-octave
keyboard (built with Loog) that talks USB-C MIDI. So "detect what the learner
pressed" is not the gap.

The gap is **repertoire**. Every existing app teaches *its own* arrangements on
*its own* curriculum. None of them let you walk up with the song stuck in your
head, or the sheet music already on your stand, and learn *that*.

There's a structural reason for that, and it's the same reason this is a
defensible idea: distributing transcriptions of in-copyright songs requires
per-song print and arrangement licences. A large company cannot ship
"upload any sheet music and we'll teach it to you." A tool that processes a
score the *user already owns*, on the user's own machine, sits somewhere very
different.

That constraint shapes the codebase: everything bundled in `src/music/lessons.ts`
is public domain, and user music is expected to arrive through an import path.

## The core trick

Blind polyphonic transcription — "which of these 88 keys is sounding?" — is a
real research problem. Reasonable open models exist (Onsets & Frames, Onsets &
Velocities, Basic Pitch) but they are heavy, and the good ones are not
real-time.

A *learning* app never has to answer that question. It always knows what it
just asked for. So the question becomes "is the expected E4 sounding right
now?", over a candidate set of about ten notes rather than eighty-eight. That
collapses to an FFT and some harmonic bookkeeping, with no model at all.

`src/audio/MicInput.ts` implements it. Every note in the scan range is always
evaluated, so a wrong note still shows up in red; expectation is a prior (a
lower bar), not a filter.

1. Linear magnitude spectrum from an `AnalyserNode` (8192-point, ~5.9 Hz bins),
   over a slow per-bin noise floor so room tone stops counting as signal.
2. **Peak-to-note assignment.** Each local maximum is refined with a parabolic
   fit on the dB spectrum and assigned to the nearest note, within ±40 cents.
   Only notes that own a real peak are candidates, which is what stops a loud
   C4's skirt from nominating B3 and C♯4. The cents offset is kept for the
   tuner.
3. Weighted harmonic sum per candidate, each partial capped relative to the
   fundamental, with a search window that widens per harmonic because piano
   partials run sharp (`f_h ≈ h·f₀·√(1 + B·h²)`).
4. **Iterative peeling**: accept the strongest candidate (ranked on the raw sum,
   since scores saturate), subtract its partials, repeat. Subtraction is
   model-based (about 1/h of the fundamental) where the lesson expects a note
   on that partial, so C3 and C4 together survive; a hard cut everywhere else,
   so a bass note's loud second partial does not become a phantom octave.
   A candidate better explained as a partial of a lower note waits its turn.
   A dynamic-range gate drops anything 16 dB under the loudest note.
5. Note-on needs three consecutive frames (~50 ms); the first frames of a
   hammer strike are broadband noise. After a release, that note's partials
   need extra confirmation for 200 ms while the tail is still in the window.

Spectral flux runs alongside as an onset signal, which lets a repeated note
re-trigger while the previous one is still ringing under the sustain pedal.

### Testing the whole journey

`tools/run.mjs` imports a score and learns it the way a learner would,
following the plan's own "next" button through every stage of every phrase,
playing the timed stage on the clock, until the Finis screen:

```bash
node tools/run.mjs scores/cornfield-chase.mid --hands both --mistakes --every 8 --shots /tmp/shots
```

It reports every run, the results-screen text, ✦, errors and frame cost, and
exits non-zero on a console error. Cornfield Chase: 108 runs, 27 phrases,
no errors, under 7 minutes.

### Testing the detector

The room cannot be unit-tested, so `src/audio/dsptest.ts` substitutes
oscillators for it. In the browser console on any page:

```js
import('/src/audio/dsptest.ts').then(m => m.runDspTest())
```

Thirteen cases, from a single primed note to a five-note two-hand chord. As
of 2026-10-08 ten pass deterministically. The three that do not are by design
or documented: an octave or a chord note that sits exactly on a lower note's
partial is absorbed in free play (it passes when the lesson expects it), and
a tone 50 dB down is below the default threshold (the sensitivity slider
covers it). Synthetic tones are not a piano; the real test is the listening
room.

## Architecture

```
src/
  app/
    router.ts         hash router; screens are sections with data-screen
  audio/
    NoteInput.ts      the seam — everything is note-on / note-off
    MicInput.ts       expectation-conditioned FFT detection
    MidiInput.ts      Web MIDI; exact, and the ground truth to test the mic against
    QwertyInput.ts    computer keys, for developing without a piano in the room
    dsptest.ts        the detector driven by oscillators, from the console
  music/
    notes.ts          MIDI ↔ name ↔ frequency
    chords.ts         names a set of notes the way a teacher says it
    lessons.ts        public-domain lesson data, plus onsets and bars (withTiming)
    import/
      index.ts        dispatch by file extension
      musicxml.ts     MusicXML → Lesson (fingering, hands, ties, chords, bars)
      mxl.ts          minimal ZIP reader for compressed MusicXML
      midi.ts         Standard MIDI File → Lesson
  lesson/
    LessonSession.ts  the scoring loop
    phrases.ts        a piece in four-bar phrases
    progress.ts       stars, streaks, minutes, saved scores (localStorage)
  ui/
    Keyboard.ts       the SVG piano
    river.ts          three.js note river: bars with a shader halo, sparks on hit
    ambient.ts        three.js motes: dust by day, fireflies by night
  styles/
    tokens.css        the design system, light and night
    app.css
```

`NoteInput` is the only interface that matters. Adding a better detector later
means writing one more class and changing one line in `main.ts`.

### Two deliberate design calls

**The keyboard is 2D, not 3D.** A perspective keyboard demos beautifully and
teaches badly: foreshortening makes the black keys ambiguous toward the back,
and a "press this" highlight ends up occluded by whatever hand is in front of
it. The one surface that must never be ambiguous is that one. The three.js
budget goes on the river above it and the room behind it. The river draws
each note as a rounded bar whose glow is part of its own shader — no bloom
pass, because a full-screen bloom cost 9 ms a frame and the halo costs under
0.1 ms — and it is driven by position, not the clock, so it flows when you
play and rests on the key when you don't.

**Lessons are untimed.** The session waits at each step until you play it.
Being dropped for hesitating is the single most common reason beginners quit.
Tempo becomes a goal you opt into once the notes are under your fingers, not a
gate on getting through the first bar.

## Status

Working:

- Mic, MIDI and computer-keyboard input behind one interface, with a
  console-driven detector test
- The river, the lit target key with finger number, the red wrong key, chord
  want vs played, directional nudges, sparks on a hit
- **MusicXML and MIDI import** with bars and onsets; imported scores persist
- Phrases, stars, mastery gates, streak, daily goal, resume
- Light and night themes, the pitch deck, draft pricing
- The painted room, the book that fills in as you play, the first-visit
  walkthrough
- Stages per phrase (hands apart, together, in time with a count-in), the
  Finis screen with confetti and piece stats, hand-position and leap hints,
  the tuner ring in the listening room
- An end-to-end driver that learns a whole piece and checks every screen

Not built yet:

- **A tempo ladder** above 70%: the timed stage runs at one tempo today.
- **Beamed notes** in the book; dense bars use flags.
- **A photo of sheet music (OMR).** The wrapper exists, see above; the
  environment is not installed.
- Real-piano validation of the microphone path in the learner's room.
- Other instruments.

### A licensing note for later

Not urgent for a side project, but it will matter if this ever ships
commercially:

| Thing | Licence | Commercial? |
|---|---|---|
| Basic Pitch | Apache-2.0 | Yes |
| `iamusica_demo` (Onsets & Velocities) | GPL-3.0 | Copyleft |
| MAESTRO dataset | CC BY-NC-SA 4.0 | **No** |

MAESTRO is what nearly every good piano-transcription model is trained on, so
"just use a pretrained model" quietly inherits a non-commercial restriction.
The current FFT approach has no such problem — it isn't trained on anything.

## License

Étude is released under the [PolyForm Noncommercial License 1.0.0](LICENSE). You can use, change and share it for personal, learning and research purposes. Commercial use needs my permission, so get in touch if that is what you have in mind.
