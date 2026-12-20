import {
  LESSONS,
  lessonRange,
  withTiming,
  handOfNote,
  notesOfHand,
  type Lesson,
  type Step,
} from "./music/lessons";
import { importScore } from "./music/import";
import { fullNoteName } from "./music/notes";
import { chordName } from "./music/chords";
import { LessonSession, type SessionReport } from "./lesson/LessonSession";
import { TimedSession, type TimedReport } from "./lesson/TimedSession";
import {
  splitIntoPhrases,
  phraseLesson,
  stagesFor,
  STAGE_LABEL,
  STAGE_SHORT,
  type Phrase,
  type Stage,
} from "./lesson/phrases";
import { confetti } from "./ui/confetti";
import * as progress from "./lesson/progress";
import { Keyboard } from "./ui/Keyboard";
import { River } from "./ui/river";
import { Sheet } from "./ui/sheet";
import { mountAmbient } from "./ui/ambient";
import { mountScene } from "./ui/scene";
import { go, onRoute, startRouter, route } from "./app/router";
import { mountWalkthrough, showWalkthrough } from "./app/walkthrough";
import type { NoteInput } from "./audio/NoteInput";
import { MicInput } from "./audio/MicInput";
import { MidiInput } from "./audio/MidiInput";
import { QwertyInput } from "./audio/QwertyInput";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const el = {
  // chrome
  themeToggle: $<HTMLButtonElement>("themeToggle"),
  streakChip: $<HTMLElement>("streakChip"),
  xpChip: $<HTMLElement>("xpChip"),
  ambient: $<HTMLCanvasElement>("ambient"),
  // home
  homeResume: $<HTMLElement>("homeResume"),
  resumeTitle: $<HTMLElement>("resumeTitle"),
  resumeSub: $<HTMLElement>("resumeSub"),
  resumeMap: $<HTMLElement>("resumeMap"),
  resumeBtn: $<HTMLButtonElement>("resumeBtn"),
  beginBtn: $<HTMLButtonElement>("beginBtn"),
  tuneBtn: $<HTMLButtonElement>("tuneBtn"),
  todayRing: $<HTMLElement>("todayRing"),
  todayMinutes: $<HTMLElement>("todayMinutes"),
  todayGoal: $<HTMLElement>("todayGoal"),
  todayLine: $<HTMLElement>("todayLine"),
  // library
  shelf: $<HTMLElement>("shelf"),
  drop: $<HTMLElement>("drop"),
  fileInput: $<HTMLInputElement>("fileInput"),
  handPick: $<HTMLElement>("handPick"),
  bringError: $<HTMLElement>("bringError"),
  // plan
  planTitle: $<HTMLElement>("planTitle"),
  planMeta: $<HTMLElement>("planMeta"),
  planBlurb: $<HTMLElement>("planBlurb"),
  planSay: $<HTMLElement>("planSay"),
  phraseMap: $<HTMLElement>("phraseMap"),
  planStart: $<HTMLButtonElement>("planStart"),
  planWhole: $<HTMLButtonElement>("planWhole"),
  planForget: $<HTMLButtonElement>("planForget"),
  planStats: $<HTMLElement>("planStats"),
  planPct: $<HTMLElement>("planPct"),
  planFill: $<HTMLElement>("planFill"),
  // play
  pieceTitle: $<HTMLElement>("pieceTitle"),
  pieceMeta: $<HTMLElement>("pieceMeta"),
  stepCount: $<HTMLElement>("stepCount"),
  stageMode: $<HTMLElement>("stageMode"),
  countIn: $<HTMLElement>("countIn"),
  progressFill: $<HTMLElement>("progressFill"),
  progressMark: $<HTMLElement>("progressMark"),
  chordWant: $<HTMLElement>("chordWant"),
  chordPlayed: $<HTMLElement>("chordPlayed"),
  chordVerdict: $<HTMLElement>("chordVerdict"),
  callFinger: $<HTMLElement>("callFinger"),
  riverCanvas: $<HTMLCanvasElement>("riverCanvas"),
  sheetCanvas: $<HTMLCanvasElement>("sheetCanvas"),
  pageFlip: $<HTMLElement>("pageFlip"),
  scene: $<HTMLElement>("scene"),
  walk: $<HTMLElement>("walk"),
  riverFallback: $<HTMLElement>("riverFallback"),
  keyboardMount: $<HTMLElement>("keyboardMount"),
  coachBox: $<HTMLElement>("coachBox"),
  coach: $<HTMLElement>("coach"),
  sourcesPlay: $<HTMLElement>("sourcesPlay"),
  statusPlay: $<HTMLElement>("statusPlay"),
  backBtn: $<HTMLButtonElement>("backBtn"),
  skipBtn: $<HTMLButtonElement>("skipBtn"),
  labelsToggle: $<HTMLInputElement>("labelsToggle"),
  // done
  doneStars: $<HTMLElement>("doneStars"),
  doneTitle: $<HTMLElement>("doneTitle"),
  doneLine: $<HTMLElement>("doneLine"),
  doneXp: $<HTMLElement>("doneXp"),
  doneStage: $<HTMLElement>("doneStage"),
  doneStats: $<HTMLElement>("doneStats"),
  doneMap: $<HTMLElement>("doneMap"),
  doneNext: $<HTMLButtonElement>("doneNext"),
  doneAgain: $<HTMLButtonElement>("doneAgain"),
  donePlan: $<HTMLAnchorElement>("donePlan"),
  // finis
  finisPiece: $<HTMLElement>("finisPiece"),
  finisLine: $<HTMLElement>("finisLine"),
  finisStats: $<HTMLElement>("finisStats"),
  finisMap: $<HTMLElement>("finisMap"),
  finisAll: $<HTMLButtonElement>("finisAll"),
  // tuner
  tunerRing: $<HTMLElement>("tunerRing"),
  tunerNote: $<HTMLElement>("tunerNote"),
  tunerCents: $<HTMLElement>("tunerCents"),
  recordBtn: $<HTMLButtonElement>("recordBtn"),
  recordStatus: $<HTMLElement>("recordStatus"),
  micDebug: $<HTMLElement>("micDebug"),
  // tune
  sources: $<HTMLElement>("sources"),
  meterFill: $<HTMLElement>("meterFill"),
  status: $<HTMLElement>("status"),
  heard: $<HTMLElement>("heard"),
  listenMount: $<HTMLElement>("listenMount"),
  sensitivity: $<HTMLInputElement>("sensitivity"),
  sensitivityValue: $<HTMLElement>("sensitivityValue"),
  // pitch
  deck: $<HTMLElement>("deck"),
  deckPrev: $<HTMLButtonElement>("deckPrev"),
  deckNext: $<HTMLButtonElement>("deckNext"),
  deckCount: $<HTMLElement>("deckCount"),
};

const FINGER_NAMES = ["", "thumb", "index", "middle", "ring", "little"];

// -- state -------------------------------------------------------------------

let input: NoteInput | null = null;
let inputKind: "mic" | "midi" | "qwerty" | null = null;
let micRef: MicInput | null = null;
let keyboard: Keyboard | null = null;
let listenKeyboard: Keyboard | null = null;
let river: River | null = null;
let sheet: Sheet | null = null;
let session: LessonSession | null = null;
let timed: TimedSession | null = null;

/** The piece being learned, with timing filled in, and its phrases. */
let piece: Lesson | null = null;
let phrases: Phrase[] = [];
/** -1 means the whole piece. */
let phraseIndex = 0;
let stage: Stage = "notes";
let lastReport: SessionReport | TimedReport | null = null;
/** Tempo for the timed stage, as a fraction of the piece's marked tempo. */
const TIMED_FRACTION = 0.7;

const imported: Lesson[] = progress.savedImports();
let handChoice: "right" | "left" | "both" = "right";

const pressedNow = new Set<number>();
const scene = mountScene(el.scene);
const ambient = mountAmbient(el.ambient);

// -- theme -------------------------------------------------------------------

function applyTheme(theme: "light" | "night") {
  document.documentElement.dataset.theme = theme;
  progress.learner().theme = theme;
  progress.save();
  // Dust motes in lamplight by day; fireflies by night.
  ambient?.setColor(theme === "night" ? 0xffd98a : 0xd8b784);
  ambient?.setIntensity(theme === "night" ? 0.8 : 0.35);
  scene.setTheme(theme);
  sheet?.setNight(theme === "night");
}
applyTheme(progress.learner().theme);
el.themeToggle.addEventListener("click", () =>
  applyTheme(document.documentElement.dataset.theme === "night" ? "light" : "night"),
);

function refreshChips(bump = false) {
  el.streakChip.textContent = `☽ ${progress.streakDays()}`;
  el.xpChip.textContent = `✦ ${progress.learner().xp}`;
  if (bump) {
    el.xpChip.classList.add("is-bump");
    setTimeout(() => el.xpChip.classList.remove("is-bump"), 300);
  }
}

// -- lessons lookup ----------------------------------------------------------

function allLessons(): Lesson[] {
  return [...LESSONS, ...imported];
}

function findLesson(id: string): Lesson | undefined {
  return allLessons().find((l) => l.id === id);
}

const stagesOf = (i: number): string[] => (phrases[i] ? stagesFor(phrases[i]) : []);

/** The phrase and stage the learner should do next in the loaded piece. */
function nextUp(): { phrase: number; stage: Stage } | null {
  if (!piece) return null;
  for (let i = 0; i < phrases.length; i++) {
    const st = progress.nextStage(piece.id, i, stagesFor(phrases[i]));
    if (st) return { phrase: i, stage: st };
  }
  return null;
}

/** Load a piece into memory with timing and phrases. Cheap, so done per route. */
function loadPiece(id: string): boolean {
  const raw = findLesson(id);
  if (!raw) return false;
  if (piece?.id !== id) {
    piece = withTiming(raw);
    phrases = splitIntoPhrases(piece);
  }
  return true;
}

// -- input plumbing ----------------------------------------------------------

function attach(next: NoteInput) {
  next.onNoteOn(onNoteOn);
  next.onNoteOff(onNoteOff);
  input = next;
}

function onNoteOn(e: { midi: number; velocity: number; time: number }) {
  pressedNow.add(e.midi);
  paintPressed();
  session?.noteOn(e);
  timed?.noteOn(e);
}

function onNoteOff(e: { midi: number; velocity: number; time: number }) {
  pressedNow.delete(e.midi);
  paintPressed();
  session?.noteOff(e);
  timed?.noteOff(e);
}

/** Whichever session is running, for the parts that only need the step. */
function liveStep(): Step | undefined {
  return session?.currentStep ?? timed?.currentStep;
}

function paintPressed() {
  keyboard?.setPressed(pressedNow);
  listenKeyboard?.setPressed(pressedNow);

  const sorted = [...pressedNow].sort((a, b) => a - b);
  const names = sorted.map((m) => fullNoteName(m));
  if (names.length === 0) {
    const idle = document.createElement("span");
    idle.className = "heard-idle";
    idle.textContent = "waiting for a note…";
    el.heard.replaceChildren(idle);
  } else {
    el.heard.textContent = names.join("  ");
  }

  // The side-by-side: what the score wants, what you played.
  const step = liveStep();
  if (sorted.length === 0) {
    el.chordPlayed.textContent = "—";
    el.chordPlayed.className = "chord-name is-played";
    el.chordVerdict.textContent = "";
    return;
  }
  el.chordPlayed.textContent = letters(sorted);
  if (step) {
    const wrong = sorted.filter((m) => !step.midi.includes(m));
    const allRight = wrong.length === 0;
    el.chordPlayed.className = `chord-name is-played ${allRight ? "is-right" : "is-wrong"}`;
    el.chordVerdict.textContent = allRight
      ? sorted.length < step.midi.length
        ? "right so far"
        : "yes"
      : `${wrong.map((m) => fullNoteName(m)).join(", ")} ${wrong.length === 1 ? "is" : "are"} not in it`;
  } else {
    el.chordPlayed.className = "chord-name is-played";
    el.chordVerdict.textContent = sorted.length >= 3 ? chordName(sorted) : "";
  }
}

/** "C E G" — letters with octaves only when a note is away from the middle. */
function letters(midi: number[]): string {
  return midi
    .slice()
    .sort((a, b) => a - b)
    .map((m) => (m >= 48 && m < 72 ? fullNoteName(m).replace(/\d$/, "") : fullNoteName(m)))
    .join(" ");
}

/**
 * What to play, in words a beginner reads: the letters, split by hand when a
 * step uses both. The chord name is a footnote, never the headline.
 */
function describeStep(step: Step): { main: string; sub: string } {
  const left = notesOfHand(step, "left");
  const right = notesOfHand(step, "right");
  const chord = step.midi.length >= 3 ? ` · ${chordName(step.midi)}` : "";
  if (left.length && right.length) {
    return {
      main: `${letters(right)}`,
      sub: `right hand · left hand plays ${letters(left)}${chord}`,
    };
  }
  const only = left.length ? "left hand" : "right hand";
  const fingers = fingerLine(step);
  return {
    main: letters(step.midi),
    sub: `${fingers || only}${chord}`,
  };
}

function currentInput(): NoteInput | null {
  return input;
}

/** Bumped on every source request, so a slow one can tell it was superseded. */
let sourceRequest = 0;

async function useSource(kind: "mic" | "midi" | "qwerty") {
  if (inputKind === kind) return;
  const request = ++sourceRequest;

  input?.stop();
  input = null;
  inputKind = null;
  micRef = null;
  pressedNow.clear();
  paintPressed();
  setStatus("connecting…", "");

  try {
    let next: NoteInput;
    let status: string;
    switch (kind) {
      case "mic": {
        const mic = new MicInput();
        mic.setSensitivity(parseFloat(el.sensitivity.value));
        await mic.start();
        next = mic;
        status = "listening — play your piano";
        break;
      }
      case "midi": {
        const midi = new MidiInput();
        await midi.start();
        next = midi;
        status = midi.devices().join(", ") || "connected";
        break;
      }
      case "qwerty": {
        const qwerty = new QwertyInput();
        await qwerty.start();
        next = qwerty;
        status = "A–L are the white keys, W–P the black";
        break;
      }
    }

    // The microphone prompt can take seconds. If the learner picked another
    // source meanwhile, this one is late: drop it rather than replace theirs.
    if (request !== sourceRequest) {
      next.stop();
      return;
    }

    attach(next);
    inputKind = kind;
    if (kind === "mic") {
      micRef = next as MicInput;
      pollLevel(micRef);
    }
    setStatus(status, "is-live");

    if (route().screen === "play" && !session && !timed) {
      startSession();
    } else {
      const step = liveStep();
      currentInput()?.setExpectation(step ? step.midi : []);
    }
  } catch (err) {
    if (request === sourceRequest) setStatus(messageFor(err), "is-error");
  }

  renderSources();
}

function messageFor(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/denied|NotAllowed/i.test(msg)) {
    return "microphone blocked — allow it in the address bar, or use the computer keys";
  }
  if (/NotFound|no midi/i.test(msg)) return "nothing found — try another source";
  return msg;
}

function setStatus(text: string, cls: string) {
  el.status.textContent = text;
  el.status.className = `console-status ${cls}`;
  el.statusPlay.textContent = text;
  el.statusPlay.className = `console-status is-compact ${cls}`;
}

function pollLevel(mic: MicInput) {
  const step = () => {
    if (input !== mic) return;
    el.meterFill.style.width = `${Math.min(100, mic.level * 100)}%`;
    requestAnimationFrame(step);
  };
  step();
}

function renderSources() {
  const options: Array<{ kind: "mic" | "midi" | "qwerty"; label: string }> = [
    { kind: "mic", label: "microphone" },
    { kind: "midi", label: "MIDI keyboard" },
    { kind: "qwerty", label: "computer keys" },
  ];
  for (const mount of [el.sources, el.sourcesPlay]) {
    mount.replaceChildren(
      ...options.map(({ kind, label }) => {
        const b = document.createElement("button");
        b.className = "source-btn";
        b.type = "button";
        b.role = "radio";
        b.textContent = label;
        b.setAttribute("aria-checked", String(inputKind === kind));
        if (kind === "midi" && !MidiInput.isSupported()) {
          b.disabled = true;
          b.title = "This browser has no Web MIDI support.";
        }
        b.addEventListener("click", () => void useSource(kind));
        return b;
      }),
    );
  }
}

// -- home --------------------------------------------------------------------

function renderHome() {
  refreshChips();
  const last = progress.lastPiece();
  const lesson = last && findLesson(last.id);
  if (last && lesson) {
    loadPiece(lesson.id);
    const ph = phrases;
    el.homeResume.hidden = false;
    el.resumeTitle.textContent = lesson.title;
    const stats = progress.pieceStats(lesson.id, ph.length, stagesOf);
    const next = nextUp();
    el.resumeSub.textContent = [
      lesson.composer,
      `${Math.round(stats.completion * 100)}% complete`,
      next ? `next: phrase ${next.phrase + 1}, ${STAGE_LABEL[next.stage]}` : "every phrase mastered",
    ]
      .filter(Boolean)
      .join(" · ");
    renderMap(el.resumeMap, lesson.id, ph, next?.phrase ?? last.progress.lastPhrase);
    el.resumeBtn.textContent = next ? `Continue · phrase ${next.phrase + 1}` : "Play it start to finish";
    el.resumeBtn.onclick = () =>
      go(next ? `play/${lesson.id}/${next.phrase}/${next.stage}` : `play/${lesson.id}/all`);
  } else {
    el.homeResume.hidden = true;
  }

  const minutes = progress.minutesToday();
  const goal = progress.learner().dailyGoalMinutes;
  el.todayMinutes.textContent = String(Math.floor(minutes));
  el.todayGoal.textContent = String(goal);
  el.todayRing.style.setProperty("--pct", String(Math.min(100, (minutes / goal) * 100)));
  el.todayLine.textContent =
    minutes >= goal
      ? "Today's practice is done. Anything more is a gift."
      : minutes > 0
        ? `${Math.ceil(goal - minutes)} more minutes closes the ring.`
        : "A little every day beats a lot once.";
}

function renderMap(mount: HTMLElement, lessonId: string, ph: Phrase[], now: number) {
  mount.replaceChildren(
    ...ph.map((p) => {
      const s = document.createElement("span");
      const rec = progress.phraseRecord(lessonId, p.index);
      const done = progress.isMastered(lessonId, p.index, stagesFor(p));
      s.className = `is-${done ? 3 : Math.min(2, rec.stars)}${p.index === now ? " is-now" : ""}`;
      s.title = `${p.label}: ${done ? "mastered" : `${(rec.cleared ?? []).length} of ${stagesFor(p).length} stages`}`;
      return s;
    }),
  );
}

el.beginBtn.addEventListener("click", () => go("library"));
el.tuneBtn.addEventListener("click", () => go("tune"));

// -- library -----------------------------------------------------------------

function renderShelf() {
  const all = allLessons();
  el.shelf.replaceChildren(
    ...all.map((lesson, i) => {
      const isImported = i >= LESSONS.length;
      const card = document.createElement("button");
      card.className = `card${isImported ? " is-imported" : ""}`;
      card.type = "button";
      card.innerHTML = `
        <p class="card-no">${isImported ? "Yours" : `Study no. ${i + 1}`}</p>
        <h3 class="card-title"></h3>
        <p class="card-composer"></p>
        <div class="pips">
          ${[1, 2, 3, 4, 5]
            .map((n) => `<span class="pip ${n <= lesson.difficulty ? "is-filled" : ""}"></span>`)
            .join("")}
          <span class="pips-label"></span>
        </div>`;
      card.querySelector(".card-title")!.textContent = lesson.title;
      card.querySelector(".card-composer")!.textContent = [lesson.composer, lesson.year]
        .filter(Boolean)
        .join(" · ");
      const ph = splitIntoPhrases(withTiming(lesson));
      const mastered = ph.filter((p) => progress.isMastered(lesson.id, p.index, stagesFor(p))).length;
      card.querySelector(".pips-label")!.textContent =
        mastered > 0
          ? `${Math.round((mastered / ph.length) * 100)}% · ${mastered}/${ph.length} phrases`
          : lesson.keySignature || `${ph.length} phrases`;
      card.addEventListener("click", () => go(`piece/${lesson.id}`));
      return card;
    }),
  );
}

function renderHandPick() {
  const options: Array<{ value: typeof handChoice; label: string }> = [
    { value: "right", label: "right hand" },
    { value: "left", label: "left hand" },
    { value: "both", label: "both hands" },
  ];
  el.handPick.replaceChildren(
    ...options.map(({ value, label }) => {
      const b = document.createElement("button");
      b.className = "source-btn";
      b.type = "button";
      b.role = "radio";
      b.textContent = label;
      b.setAttribute("aria-checked", String(handChoice === value));
      b.addEventListener("click", () => {
        handChoice = value;
        renderHandPick();
      });
      return b;
    }),
  );
}

async function handleFile(file: File) {
  el.bringError.hidden = true;
  try {
    const lesson = await importScore(file, { hands: handChoice });
    lesson.id = progress.stableId(lesson);
    const existing = imported.findIndex((l) => l.id === lesson.id);
    if (existing >= 0) imported[existing] = lesson;
    else imported.push(lesson);
    progress.rememberImport(lesson);
    renderShelf();
    go(`piece/${lesson.id}`);
  } catch (err) {
    el.bringError.textContent = err instanceof Error ? err.message : "Couldn't read that file.";
    el.bringError.hidden = false;
  }
}

el.drop.addEventListener("click", () => el.fileInput.click());
el.drop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    el.fileInput.click();
  }
});
el.fileInput.addEventListener("change", () => {
  const file = el.fileInput.files?.[0];
  if (file) void handleFile(file);
  el.fileInput.value = "";
});
for (const type of ["dragenter", "dragover"]) {
  el.drop.addEventListener(type, (e) => {
    e.preventDefault();
    el.drop.classList.add("is-over");
  });
}
for (const type of ["dragleave", "drop"]) {
  el.drop.addEventListener(type, (e) => {
    e.preventDefault();
    el.drop.classList.remove("is-over");
  });
}
el.drop.addEventListener("drop", (e) => {
  const file = (e as DragEvent).dataTransfer?.files?.[0];
  if (file) void handleFile(file);
});

// -- the plan ----------------------------------------------------------------

function renderPlan() {
  if (!piece) return;
  const p = piece;
  const stats = progress.pieceStats(p.id, phrases.length, stagesOf);
  const next = nextUp();

  el.planTitle.textContent = p.title;
  el.planMeta.textContent = [p.composer, p.year, p.keySignature, `${p.tempo} bpm`, `${p.beatsPerBar ?? 4}/4`]
    .filter(Boolean)
    .join(" · ");
  el.planBlurb.textContent = p.blurb;
  el.planForget.hidden = !imported.some((l) => l.id === p.id);

  el.planPct.textContent = `${Math.round(stats.completion * 100)}%`;
  el.planFill.style.width = `${stats.completion * 100}%`;

  const minutesLeft = Math.max(1, Math.round((phrases.length - stats.mastered) * 4));
  el.planSay.textContent = next
    ? stats.mastered === 0
      ? `${phrases.length} phrases, ${p.steps.length} notes. One at a time: phrase 1, ${STAGE_LABEL[next.stage]}. About ${minutesLeft} minutes of practice to the end, in whatever sittings you like.`
      : `${stats.mastered} of ${phrases.length} phrases mastered. Next up: phrase ${next.phrase + 1}, ${STAGE_LABEL[next.stage]}. About ${minutesLeft} minutes left.`
    : `Every phrase is mastered. Play it start to finish, then try it faster.`;

  el.phraseMap.replaceChildren(
    ...phrases.map((ph) => {
      const stages = stagesFor(ph);
      const rec = progress.phraseRecord(p.id, ph.index);
      const unlocked = progress.isUnlocked(p.id, ph.index, ph.index > 0 ? stagesFor(phrases[ph.index - 1]) : []);
      const done = progress.isMastered(p.id, ph.index, stages);
      const nextHere = progress.nextStage(p.id, ph.index, stages);
      const isNext = next?.phrase === ph.index;
      const b = document.createElement("button");
      b.type = "button";
      b.role = "listitem";
      b.className = `phrase${isNext ? " is-now" : ""}${done ? " is-mastered" : ""}`;
      b.disabled = !unlocked;
      b.innerHTML = `
        <p class="phrase-label"></p>
        <p class="phrase-bars"></p>
        <div class="stage-pips"></div>
        <p class="phrase-stars"></p>
        <span class="phrase-lock" aria-hidden="true"></span>`;
      b.querySelector(".phrase-label")!.textContent = ph.label;
      b.querySelector(".phrase-bars")!.textContent =
        `bars ${ph.bars[0] + 1}–${ph.bars[1] + 1} · ${ph.steps.length} notes`;
      const pips = b.querySelector(".stage-pips")!;
      for (const st of stages) {
        const pip = document.createElement("span");
        const cleared = (rec.cleared ?? []).includes(st);
        pip.className = `stage-pip${cleared ? " is-done" : st === nextHere ? " is-next" : ""}`;
        pip.textContent = STAGE_SHORT[st];
        pip.title = STAGE_LABEL[st] + (cleared ? " · cleared" : "");
        pips.appendChild(pip);
      }
      b.querySelector(".phrase-stars")!.textContent =
        "★".repeat(rec.stars) + "☆".repeat(3 - rec.stars) + (done ? "  mastered" : "");
      b.querySelector(".phrase-lock")!.textContent = unlocked ? "" : "🔒";
      b.addEventListener("click", () => go(`play/${p.id}/${ph.index}/${nextHere ?? "both"}`));
      return b;
    }),
  );

  el.planStart.textContent = next
    ? `${stats.mastered === 0 && next.phrase === 0 ? "Start" : "Continue"} · phrase ${next.phrase + 1}, ${STAGE_LABEL[next.stage]}`
    : "Play the whole piece";
  el.planStart.onclick = () => go(next ? `play/${p.id}/${next.phrase}/${next.stage}` : `play/${p.id}/all`);
  el.planWhole.onclick = () => go(`play/${p.id}/all`);
  el.planForget.onclick = () => {
    const i = imported.findIndex((l) => l.id === p.id);
    if (i >= 0) imported.splice(i, 1);
    progress.forgetImport(p.id);
    renderShelf();
    go("library");
  };

  const rows: Array<[string, string]> = [
    ["mastered", `${stats.mastered}/${phrases.length}`],
    ["minutes here", String(Math.round(stats.minutes))],
    ["notes played", String(stats.notes)],
    ["accuracy", stats.notes ? `${Math.round(stats.accuracy * 100)}%` : "—"],
    ["stars", `${stats.stars}/${phrases.length * 3}`],
  ];
  renderStats(el.planStats, rows);
}

function renderStats(mount: HTMLElement, rows: Array<[string, string]>) {
  mount.replaceChildren(
    ...rows.map(([term, value]) => {
      const wrap = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = term;
      const dd = document.createElement("dd");
      dd.textContent = value;
      wrap.append(dt, dd);
      return wrap;
    }),
  );
}

// -- the stage ---------------------------------------------------------------

function currentLesson(): Lesson | null {
  if (!piece) return null;
  if (phraseIndex < 0) return piece;
  const ph = phrases[phraseIndex];
  return ph ? phraseLesson(piece, ph, stage) : piece;
}

function stopSessions() {
  session = null;
  timed?.stop();
  timed = null;
}

async function openStage() {
  const lesson = currentLesson();
  if (!lesson || !piece) return;
  stopSessions();
  lastReport = null;
  el.countIn.hidden = true;

  const ph = phraseIndex >= 0 ? phrases[phraseIndex] : null;
  el.pieceTitle.textContent = piece.title;
  el.pieceMeta.textContent = ph
    ? `${ph.label} of ${phrases.length} · bars ${ph.bars[0] + 1}–${ph.bars[1] + 1}`
    : `the whole piece · ${phrases.length} phrases`;
  el.stageMode.textContent = ph
    ? stage === "time"
      ? `in time · ${timedTempo()} bpm`
      : STAGE_LABEL[stage]
    : "start to finish";

  const { lo, hi } = lessonRange(lesson);
  const mid = Math.round((lo + hi) / 2);
  const half = Math.max(18, Math.ceil((hi - lo) / 2) + 3);
  el.keyboardMount.replaceChildren();
  keyboard = new Keyboard(el.keyboardMount, {
    lo: Math.max(21, mid - half),
    hi: Math.min(108, mid + half),
    labels: el.labelsToggle.checked,
  });

  river ??= new River(el.riverCanvas, { lookahead: 4 });
  const ok = river.mount(keyboard);
  el.riverFallback.hidden = ok;
  river.setSteps(lesson.steps);

  sheet ??= new Sheet(el.sheetCanvas);
  sheet.setNight(document.documentElement.dataset.theme === "night");
  void document.fonts.load('20px "Noto Music"').then(() => sheet?.setPage(lesson.steps, piece ?? undefined));
  sheet.setPage(lesson.steps, { keySignature: piece.keySignature, beatsPerBar: piece.beatsPerBar });

  say(openingLine(lesson, ph));

  // Ask for the microphone without blocking: useSource starts the session
  // itself once any input is live, and a late answer never restarts a
  // session the learner is already in.
  if (!inputKind) void useSource("mic");
  if (input) startSession();
}

function timedTempo(): number {
  return Math.max(30, Math.round((piece?.tempo ?? 90) * TIMED_FRACTION));
}

/** What the firefly says as a phrase opens: where the hands go, and the rule. */
function openingLine(lesson: Lesson, ph: Phrase | null): string {
  const first = lesson.steps[0];
  if (!first) return "Nothing to play here.";
  const where = handPositions(lesson.steps);
  if (!ph) return `The whole piece, at your own pace. ${where}`;
  switch (stage) {
    case "right":
      return `${ph.label}, right hand alone. ${where} Play it through without a wrong note and the left hand is next.`;
    case "left":
      return `${ph.label}, left hand alone. ${where} Clean once, and then both hands together.`;
    case "both":
      return `${ph.label}, hands together. ${where} The river waits for you at every note.`;
    case "notes":
      return `${ph.label}. ${where} The river waits for you at every note; play it clean once.`;
    case "time":
      return `${ph.label}, in time at ${timedTempo()} bpm. A count-in of three, then the river flows on its own. Hit nine notes in ten and the phrase is mastered.`;
  }
}

/** "Right hand over C4 to G4, thumb on C4. Left hand on F2 to C3." */
function handPositions(steps: Step[]): string {
  const parts: string[] = [];
  for (const hand of ["right", "left"] as const) {
    const notes: number[] = [];
    let firstFinger: number | undefined;
    let firstNote: number | undefined;
    for (const st of steps) {
      st.midi.forEach((m, k) => {
        if (handOfNote(st, k) !== hand) return;
        notes.push(m);
        if (firstNote === undefined) {
          firstNote = m;
          firstFinger = st.fingers?.[k];
        }
      });
    }
    if (notes.length === 0) continue;
    const lo = Math.min(...notes);
    const hi = Math.max(...notes);
    const span = hi - lo;
    const name = hand === "right" ? "Right hand" : "Left hand";
    const range = span <= 2 ? `on ${fullNoteName(lo)}` : `over ${fullNoteName(lo)} to ${fullNoteName(hi)}`;
    const finger = firstFinger ? `, ${FINGER_NAMES[firstFinger]} on ${fullNoteName(firstNote!)}` : `, starting on ${fullNoteName(firstNote!)}`;
    const wide = span > 12 ? ". It travels more than an octave, so let the arm carry the hand" : "";
    parts.push(`${name} ${range}${finger}${wide}.`);
  }
  return parts.join(" ");
}

/** A warning before a leap, one hand at a time. */
function leapWarning(from: Step, to: Step): string | null {
  for (const hand of ["right", "left"] as const) {
    const a = notesOfHand(from, hand);
    const b = notesOfHand(to, hand);
    if (!a.length || !b.length) continue;
    const d = Math.min(...b) - Math.max(...a);
    const d2 = Math.max(...b) - Math.min(...a);
    const jump = Math.abs(d) > Math.abs(d2) ? d : d2;
    if (Math.abs(jump) >= 12) {
      const name = hand === "right" ? "right hand" : "left hand";
      return `Big move: ${name} ${jump > 0 ? "up" : "down"} to ${letters(b)}.`;
    }
  }
  return null;
}

function startSession() {
  const lesson = currentLesson();
  if (!lesson || !input) {
    stopSessions();
    return;
  }
  stopSessions();

  const onStep = (step: Step, i: number, total: number) => {
    const pct = (i / total) * 100;
    el.progressFill.style.width = `${pct}%`;
    el.progressMark.style.left = `${pct}%`;
    el.stepCount.textContent = `${i + 1} / ${total}`;
    const words = describeStep(step);
    el.chordWant.textContent = words.main;
    el.callFinger.textContent = words.sub;
    keyboard?.setTargets(
      step.midi,
      step.fingers,
      step.midi.map((_, k) => handOfNote(step, k)),
    );
    if (stage !== "time") river?.setCurrent(i);
    sheet?.setCurrent(i);
    if (step.hint) say(step.hint);
    else if (i > 0 && stage !== "time") {
      const warn = leapWarning(step, lesson.steps[i + 1] ?? step);
      if (warn) say(warn);
    }
    paintPressed();
  };

  const onCorrect = (step: Step, i: number) => {
    for (const m of step.midi) {
      keyboard?.celebrate(m);
      river?.hit(m);
    }
    sheet?.markPlayed(i);
    if (el.coachBox.classList.contains("is-scold")) say(praise(), "praise");
  };

  const onWrong = (played: number, expected: number[]) => {
    river?.miss(played);
    sheet?.markWrong();
    say(
      `That was ${fullNoteName(played)}. You want ${expected.map((m) => fullNoteName(m)).join(" and ")}. ${nudge(played, expected[0])}`,
      "scold",
    );
  };

  if (stage === "time" && phraseIndex >= 0) {
    timed = new TimedSession(lesson, input, timedTempo(), {
      onStep,
      onHit: onCorrect,
      onMiss: (step, i) => {
        sheet?.markWrong();
        for (const m of step.midi) river?.miss(m);
        say(`Missed ${letters(step.midi)}. Keep going, the music does.`, "scold");
        void i;
      },
      onWrong,
      onBeat: (beat) => river?.setBeat(beat, timed?.["index"] ?? 0),
      onCountIn: (n) => {
        el.countIn.hidden = false;
        el.countIn.textContent = String(n);
        el.countIn.style.animation = "none";
        void el.countIn.offsetWidth;
        el.countIn.style.animation = "";
        if (n === 1) setTimeout(() => (el.countIn.hidden = true), 60000 / timedTempo());
      },
      onFinish: (report) => turnPageThen(() => finishTimed(report)),
    });
    timed.start();
    return;
  }

  session = new LessonSession(lesson, input, {
    onStep,
    onCorrect,
    onWrong,
    onFinish: (report) => turnPageThen(() => finish(report)),
  });
  session.start();
}

/** The page turns before the results come up, so finishing feels like one. */
function turnPageThen(next: () => void) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!sheet || reduced) return next();
  el.pageFlip.style.backgroundImage = `url(${sheet.snapshot()})`;
  el.pageFlip.classList.remove("is-turning");
  void el.pageFlip.offsetWidth;
  el.pageFlip.classList.add("is-turning");
  setTimeout(() => {
    el.pageFlip.classList.remove("is-turning");
    next();
  }, 950);
}

const PRAISE = ["There it is.", "Yes.", "That's the one.", "Clean.", "Lovely."];
function praise() {
  return PRAISE[Math.floor(Math.random() * PRAISE.length)];
}

function say(text: string, mood: "" | "scold" | "praise" = "") {
  el.coach.textContent = text;
  el.coachBox.classList.remove("is-scold", "is-praise");
  if (mood) el.coachBox.classList.add(`is-${mood}`);
}

function nudge(played: number, expected: number): string {
  const d = expected - played;
  if (d === 0) return "";
  const dir = d > 0 ? "right" : "left";
  const n = Math.abs(d);
  if (n % 12 === 0) return `Right note, wrong octave — go ${dir}.`;
  if (n <= 2) return `One or two keys to the ${dir}.`;
  if (n <= 5) return `A little further ${dir}.`;
  return `Some way to the ${dir}.`;
}

function fingerLine(step: Step): string {
  if (!step.fingers?.length) return step.hand ? `${step.hand} hand` : "";
  const hand = step.hand === "left" ? "left hand" : "right hand";
  const names = step.fingers.map((f) => FINGER_NAMES[f] ?? `finger ${f}`).join(" and ");
  return `${hand} · ${names}`;
}

function leaveStage() {
  stopSessions();
  keyboard?.clearTargets();
  currentInput()?.setExpectation([]);
  el.countIn.hidden = true;
  paintPressed();
}

el.backBtn.addEventListener("click", () => piece && go(`piece/${piece.id}`));
el.skipBtn.addEventListener("click", () => (session ?? timed)?.skip());
el.labelsToggle.addEventListener("change", () => keyboard?.setLabels(el.labelsToggle.checked));

// -- done --------------------------------------------------------------------

function finishTimed(report: TimedReport) {
  const clean = report.accuracy >= 0.9 && report.wrongNotes <= Math.ceil(report.totalSteps / 10);
  settle({
    durationMs: report.durationMs,
    totalSteps: report.totalSteps,
    good: report.hits,
    wrongNotes: report.wrongNotes + report.misses,
    accuracy: report.accuracy,
    clean,
    tempo: report.tempo,
    longestStreak: null,
  });
}

function finish(report: SessionReport) {
  settle({
    durationMs: report.durationMs,
    totalSteps: report.totalSteps,
    good: report.cleanSteps,
    wrongNotes: report.wrongNotes,
    accuracy: report.accuracy,
    clean: report.wrongNotes <= progress.allowedWrong(report.totalSteps),
    longestStreak: report.longestStreak,
  });
}

interface Settled {
  durationMs: number;
  totalSteps: number;
  good: number;
  wrongNotes: number;
  accuracy: number;
  clean: boolean;
  tempo?: number;
  longestStreak: number | null;
}

function settle(r: Settled) {
  if (!piece) return;
  lastReport = r as unknown as SessionReport;
  const ph = phraseIndex >= 0 ? phrases[phraseIndex] : null;
  const stages: Stage[] = ph ? stagesFor(ph) : ["notes"];
  const earned = progress.recordRun(
    piece,
    Math.max(0, phraseIndex),
    {
      stage: ph ? stage : "whole",
      stages,
      accuracy: r.accuracy,
      wrongNotes: r.wrongNotes,
      notesPlayed: r.totalSteps + r.wrongNotes,
      durationMs: r.durationMs,
      clean: r.clean,
      tempo: r.tempo,
    },
    phrases.length,
    stagesOf,
  );
  refreshChips(true);

  if (earned.pieceComplete) {
    renderFinis();
    go("finis");
    setTimeout(() => confetti("sky"), 300);
    return;
  }

  const pct = Math.round(r.accuracy * 100);
  el.doneStars.replaceChildren(
    ...[1, 2, 3].map((n) => {
      const s = document.createElement("span");
      s.textContent = "★";
      if (n > earned.stars) s.className = "dim";
      return s;
    }),
  );

  const stageName = ph ? STAGE_LABEL[stage] : "start to finish";
  el.doneTitle.textContent = earned.newlyMastered
    ? `${ph?.label ?? "The piece"} mastered`
    : earned.clearedStage
      ? `${stageName}, cleared`
      : ph
        ? `${ph.label} · ${stageName}`
        : "Finis";
  el.doneStage.textContent = ph
    ? `Stage ${stages.indexOf(stage) + 1} of ${stages.length} · ${(progress.clearedStages(piece.id, phraseIndex)).length} cleared`
    : "";

  const next = nextUp();
  const nextHere: Stage | null = ph ? progress.nextStage(piece.id, phraseIndex, stages) : null;
  const allowed = progress.allowedWrong(r.totalSteps);
  const rule =
    stage === "time"
      ? "Nine notes in ten on the beat clears it."
      : allowed === 0
        ? "No wrong notes clears it."
        : `Up to ${allowed} wrong note${allowed === 1 ? "" : "s"} still clears it.`;
  el.doneLine.textContent = earned.newlyMastered
    ? next
      ? `Every stage cleared. Phrase ${next.phrase + 1} is open.`
      : "That was the last phrase."
    : earned.letThrough
      ? `Three tries and the shape is there, so this stage is cleared. It comes back around in the timed stage.${nextHere ? ` Next: ${STAGE_LABEL[nextHere]}.` : ""}`
      : earned.clearedStage
        ? nextHere
          ? `Next in this phrase: ${STAGE_LABEL[nextHere]}.`
          : ""
        : r.clean
          ? "Clean, but this stage was already cleared."
          : `${r.wrongNotes} wrong of ${r.totalSteps}. ${rule}${earned.tries >= 2 ? " One more try and it moves on regardless." : ""}`;
  el.doneXp.textContent = `+${earned.xp} ✦ · streak ${earned.streak} day${earned.streak === 1 ? "" : "s"}`;

  const rows: Array<[string, string]> = [
    [stage === "time" ? "on the beat" : "clean notes", `${r.good}/${r.totalSteps}`],
    ["accuracy", `${pct}%`],
    r.longestStreak !== null ? ["best run", String(r.longestStreak)] : ["tempo", `${r.tempo} bpm`],
    ["time", `${Math.round(r.durationMs / 1000)}s`],
  ];
  renderStats(el.doneStats, rows);
  renderMap(el.doneMap, piece.id, phrases, Math.max(0, phraseIndex));

  const target: { phrase: number; stage: Stage } | null =
    nextHere && ph ? { phrase: phraseIndex, stage: nextHere } : next;
  el.doneNext.hidden = !target;
  if (target) {
    el.doneNext.textContent =
      target.phrase === phraseIndex ? `Next: ${STAGE_LABEL[target.stage]}` : `Next: phrase ${target.phrase + 1}, ${STAGE_LABEL[target.stage]}`;
    el.doneNext.onclick = () => go(`play/${piece!.id}/${target.phrase}/${target.stage}`);
  }
  el.doneAgain.onclick = () => go(`play/${piece!.id}/${phraseIndex < 0 ? "all" : `${phraseIndex}/${stage}`}`);
  el.donePlan.href = `#/piece/${piece.id}`;

  if (earned.newlyMastered) setTimeout(() => confetti("burst"), 200);
  go("done");
}

function renderFinis() {
  if (!piece) return;
  const stats = progress.pieceStats(piece.id, phrases.length, stagesOf);
  const days = progress.learner().days.length;
  el.finisPiece.textContent = piece.title;
  el.finisLine.textContent = `Every phrase, every stage, start to finish. ${piece.title} is yours now. Play it whole, then let it get faster.`;
  renderStats(el.finisStats, [
    ["phrases", `${stats.mastered}/${phrases.length}`],
    ["notes played", String(stats.notes)],
    ["accuracy", `${Math.round(stats.accuracy * 100)}%`],
    ["minutes", String(Math.round(stats.minutes))],
    ["stars", `${stats.stars}/${phrases.length * 3}`],
    ["days", String(days)],
  ]);
  renderMap(el.finisMap, piece.id, phrases, -1);
  el.finisAll.onclick = () => go(`play/${piece!.id}/all`);
}

// -- tune --------------------------------------------------------------------

const SENSITIVITY_WORDS: Array<[number, string]> = [
  [0.7, "very eager"],
  [0.9, "eager"],
  [1.15, "normal"],
  [1.5, "strict"],
  [Infinity, "very strict"],
];
function applySensitivity() {
  const value = parseFloat(el.sensitivity.value);
  micRef?.setSensitivity(value);
  el.sensitivityValue.textContent = SENSITIVITY_WORDS.find(([limit]) => value < limit)?.[1] ?? "normal";
}
el.sensitivity.addEventListener("input", applySensitivity);

el.recordBtn.addEventListener("click", async () => {
  if (!micRef) {
    el.recordStatus.textContent = "pick the microphone first";
    return;
  }
  el.recordBtn.disabled = true;
  el.recordStatus.textContent = "recording… play a few notes, then a chord";
  try {
    const blob = await micRef.record(8);
    const name = `mic-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.wav`;
    try {
      const r = await fetch(`/__save?name=${name}`, { method: "POST", body: blob });
      if (!r.ok) throw new Error(String(r.status));
      el.recordStatus.textContent = `saved scores/${name}`;
    } catch {
      // Not on the dev server: hand it to the browser instead.
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      el.recordStatus.textContent = `downloaded ${name}`;
    }
  } catch (err) {
    el.recordStatus.textContent = err instanceof Error ? err.message : "could not record";
  }
  el.recordBtn.disabled = false;
});

// -- pitch deck --------------------------------------------------------------

let slide = 0;
function showSlide(n: number) {
  const slides = Array.from(el.deck.querySelectorAll<HTMLElement>(".slide"));
  slide = Math.max(0, Math.min(slides.length - 1, n));
  slides.forEach((s, i) => s.classList.toggle("is-active", i === slide));
  el.deckCount.textContent = `${slide + 1} / ${slides.length}`;
}
el.deckPrev.addEventListener("click", () => showSlide(slide - 1));
el.deckNext.addEventListener("click", () => showSlide(slide + 1));
document.addEventListener("keydown", (e) => {
  if (route().screen !== "pitch") return;
  if (e.key === "ArrowRight" || e.key === " ") showSlide(slide + 1);
  if (e.key === "ArrowLeft") showSlide(slide - 1);
});

// -- routing -----------------------------------------------------------------

onRoute((r, prev) => {
  if (prev?.screen === "play" && r.screen !== "play") leaveStage();
  showWalkthrough(r.screen);

  for (const a of document.querySelectorAll<HTMLAnchorElement>("[data-nav]")) {
    a.classList.toggle("is-active", a.dataset.nav === r.screen);
  }

  switch (r.screen) {
    case "home":
      renderHome();
      break;
    case "library":
      renderShelf();
      break;
    case "piece": {
      if (!loadPiece(r.params[0] ?? "")) return go("library");
      renderPlan();
      break;
    }
    case "play": {
      if (!loadPiece(r.params[0] ?? "")) return go("library");
      const which = r.params[1] ?? "0";
      phraseIndex = which === "all" ? -1 : Math.max(0, Math.min(phrases.length - 1, parseInt(which, 10) || 0));
      if (phraseIndex >= 0) {
        const stages = stagesFor(phrases[phraseIndex]);
        const prev = phraseIndex > 0 ? stagesFor(phrases[phraseIndex - 1]) : [];
        if (!progress.isUnlocked(piece!.id, phraseIndex, prev)) return go(`piece/${piece!.id}`);
        const wanted = r.params[2] as Stage | undefined;
        stage = wanted && stages.includes(wanted) ? wanted : (progress.nextStage(piece!.id, phraseIndex, stages) ?? stages[stages.length - 2]);
      } else {
        stage = "both";
      }
      void openStage();
      break;
    }
    case "done":
      if (!lastReport) return go("home");
      break;
    case "finis":
      if (!piece) return go("home");
      renderFinis();
      break;
    case "pitch":
      showSlide(slide);
      el.deck.focus({ preventScroll: true });
      break;
  }
});

// -- boot --------------------------------------------------------------------

mountWalkthrough(el.walk);
listenKeyboard = new Keyboard(el.listenMount, { lo: 36, hi: 84, labels: true });
renderSources();
renderHandPick();
applySensitivity();
paintPressed();
refreshChips();
startRouter();

// Dev hook: `__etude.river.frameMs` in the console is the stage's frame cost;
// `__etude.press(60)` / `release(60)` feed a note through the same path an
// input would, so a test can play a piece without a microphone.
Object.defineProperty(window, "__etude", {
  value: {
    get river() {
      return river;
    },
    get session() {
      return session;
    },
    get timed() {
      return timed;
    },
    get sheet() {
      return sheet;
    },
    press(midi: number) {
      onNoteOn({ midi, velocity: 0.8, time: performance.now() });
    },
    release(midi: number) {
      onNoteOff({ midi, velocity: 0, time: performance.now() });
    },
  },
});
