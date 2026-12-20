import type { Lesson } from "../music/lessons";

/**
 * What the learner has done, kept in localStorage.
 *
 * The journey has to survive a reload, or there is no journey. Everything
 * here is small and per-learner; nothing leaves the browser.
 */

export interface PhraseRecord {
  attempts: number;
  /** Runs with no wrong note first. */
  cleanRuns: number;
  bestAccuracy: number;
  stars: 0 | 1 | 2 | 3;
  /** Stages cleared, by stage id. The phrase is mastered when all are. */
  cleared?: string[];
  /** Notes played in this phrase, right and wrong, for the stats. */
  notesPlayed?: number;
  wrongNotes?: number;
  /** Best tempo (bpm) a clean timed run was played at. */
  bestTempo?: number;
  /** Attempts per stage, so a stuck stage can be let through after three. */
  tries?: Record<string, number>;
}

export interface PieceProgress {
  phrases: Record<number, PhraseRecord>;
  /** Phrase the learner was last in. */
  lastPhrase: number;
  minutes: number;
  updatedAt: string;
}

export interface Learner {
  pieces: Record<string, PieceProgress>;
  /** Days with practice, as YYYY-MM-DD. Streaks are derived, never stored. */
  days: string[];
  xp: number;
  theme: "light" | "night";
  dailyGoalMinutes: number;
  /** Screens whose first-visit line from the firefly has been dismissed. */
  walkthrough?: string[];
}

const KEY = "etude.learner.v1";

const fresh = (): Learner => ({
  pieces: {},
  days: [],
  xp: 0,
  theme: "light",
  dailyGoalMinutes: 15,
});

let cache: Learner | null = null;

export function learner(): Learner {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? { ...fresh(), ...(JSON.parse(raw) as Learner) } : fresh();
  } catch {
    cache = fresh();
  }
  return cache;
}

export function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(learner()));
  } catch {
    /* private mode: the session still works, it just won't be remembered */
  }
}

export function pieceProgress(lessonId: string): PieceProgress {
  const l = learner();
  return (l.pieces[lessonId] ??= {
    phrases: {},
    lastPhrase: 0,
    minutes: 0,
    updatedAt: new Date().toISOString(),
  });
}

export function phraseRecord(lessonId: string, phrase: number): PhraseRecord {
  const p = pieceProgress(lessonId);
  return (p.phrases[phrase] ??= { attempts: 0, cleanRuns: 0, bestAccuracy: 0, stars: 0 });
}

/** Stages the learner has cleared for a phrase. */
export function clearedStages(lessonId: string, phrase: number): string[] {
  return phraseRecord(lessonId, phrase).cleared ?? [];
}

export function isMastered(lessonId: string, phrase: number, stages: string[]): boolean {
  const cleared = clearedStages(lessonId, phrase);
  return stages.every((st) => cleared.includes(st));
}

/** The next stage to do in a phrase, or null when every stage is cleared. */
export function nextStage<S extends string>(lessonId: string, phrase: number, stages: S[]): S | null {
  const cleared = clearedStages(lessonId, phrase);
  return stages.find((st) => !cleared.includes(st)) ?? null;
}

/**
 * Phrases are unlocked in order; the first is always open. The next one opens
 * once the notes of the previous are under the fingers (its "together" or
 * "notes" stage cleared), so nobody waits on the metronome to move on.
 */
export function isUnlocked(lessonId: string, phrase: number, stagesOfPrev: string[]): boolean {
  if (phrase === 0) return true;
  const cleared = clearedStages(lessonId, phrase - 1);
  const notesStage = stagesOfPrev.includes("both") ? "both" : "notes";
  return cleared.includes(notesStage) || phraseRecord(lessonId, phrase - 1).stars >= 2;
}

export interface RunOutcome {
  stage: string;
  stages: string[];
  accuracy: number;
  wrongNotes: number;
  notesPlayed: number;
  durationMs: number;
  /** Clean enough to clear the stage. Untimed: no wrong note; timed: ≥ 90% hit. */
  clean: boolean;
  tempo?: number;
}

export interface Earned {
  stars: 0 | 1 | 2 | 3;
  xp: number;
  clearedStage: boolean;
  newlyMastered: boolean;
  streak: number;
  pieceComplete: boolean;
  /** Cleared on persistence rather than a clean run. */
  letThrough: boolean;
  tries: number;
}

/** Wrong notes allowed for a run to still count as clean: one in eight. */
export function allowedWrong(totalSteps: number): number {
  return Math.floor(totalSteps / 8);
}

/** Record a finished run and return what it earned. */
export function recordRun(
  lesson: Lesson,
  phrase: number,
  outcome: RunOutcome,
  phraseCount: number,
  stagesOf: (i: number) => string[],
): Earned {
  const l = learner();
  const piece = pieceProgress(lesson.id);
  const rec = phraseRecord(lesson.id, phrase);
  const wasMastered = isMastered(lesson.id, phrase, outcome.stages);
  const wasComplete = allMastered(lesson.id, phraseCount, stagesOf);

  rec.attempts++;
  rec.notesPlayed = (rec.notesPlayed ?? 0) + outcome.notesPlayed;
  rec.wrongNotes = (rec.wrongNotes ?? 0) + outcome.wrongNotes;
  if (outcome.wrongNotes === 0) rec.cleanRuns++;
  rec.bestAccuracy = Math.max(rec.bestAccuracy, outcome.accuracy);
  rec.cleared ??= [];
  rec.tries ??= {};
  rec.tries[outcome.stage] = (rec.tries[outcome.stage] ?? 0) + 1;
  // Three honest tries at seventy percent or better also clear a stage. A
  // learner stuck on one bar for ten minutes learns to stop, not to play.
  const letThrough = !outcome.clean && rec.tries[outcome.stage] >= 3 && outcome.accuracy >= 0.7;
  const clears = outcome.clean || letThrough;
  const clearedStage = clears && !rec.cleared.includes(outcome.stage);
  if (clearedStage) rec.cleared.push(outcome.stage);
  if (outcome.clean && outcome.tempo) rec.bestTempo = Math.max(rec.bestTempo ?? 0, outcome.tempo);

  const stars: 0 | 1 | 2 | 3 =
    outcome.accuracy >= 0.999 ? 3 : outcome.accuracy >= 0.8 ? 2 : outcome.accuracy >= 0.5 ? 1 : 0;
  rec.stars = Math.max(rec.stars, stars) as 0 | 1 | 2 | 3;

  piece.lastPhrase = phrase;
  piece.minutes += outcome.durationMs / 60000;
  piece.updatedAt = new Date().toISOString();

  const today = new Date().toISOString().slice(0, 10);
  if (!l.days.includes(today)) l.days.push(today);

  const newlyMastered = !wasMastered && isMastered(lesson.id, phrase, outcome.stages);
  const pieceComplete = !wasComplete && allMastered(lesson.id, phraseCount, stagesOf);
  const xp =
    10 + stars * 10 + (outcome.clean ? 15 : 0) + (newlyMastered ? 40 : 0) + (pieceComplete ? 200 : 0);
  l.xp += xp;
  save();

  return { stars, xp, clearedStage, newlyMastered, streak: streakDays(), pieceComplete, letThrough, tries: rec.tries[outcome.stage] };
}

export function allMastered(lessonId: string, phraseCount: number, stagesOf: (i: number) => string[]): boolean {
  for (let i = 0; i < phraseCount; i++) if (!isMastered(lessonId, i, stagesOf(i))) return false;
  return phraseCount > 0;
}

/** Totals for a piece, for the stats on the plan and the finish. */
export function pieceStats(lessonId: string, phraseCount: number, stagesOf: (i: number) => string[]) {
  const p = pieceProgress(lessonId);
  let notes = 0;
  let wrong = 0;
  let stars = 0;
  let attempts = 0;
  let mastered = 0;
  let bestTempo = 0;
  for (let i = 0; i < phraseCount; i++) {
    const r = p.phrases[i];
    if (!r) continue;
    notes += r.notesPlayed ?? 0;
    wrong += r.wrongNotes ?? 0;
    stars += r.stars;
    attempts += r.attempts;
    bestTempo = Math.max(bestTempo, r.bestTempo ?? 0);
    if (isMastered(lessonId, i, stagesOf(i))) mastered++;
  }
  return {
    minutes: p.minutes,
    notes,
    wrong,
    accuracy: notes === 0 ? 0 : (notes - wrong) / notes,
    stars,
    attempts,
    mastered,
    bestTempo,
    completion: phraseCount === 0 ? 0 : mastered / phraseCount,
  };
}

/** Consecutive days ending today or yesterday. */
export function streakDays(): number {
  const days = new Set(learner().days);
  const d = new Date();
  let n = 0;
  // A streak is alive if yesterday was practised, even before today's session.
  if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  while (days.has(d.toISOString().slice(0, 10))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function minutesToday(): number {
  const today = new Date().toISOString().slice(0, 10);
  let total = 0;
  for (const p of Object.values(learner().pieces)) {
    if (p.updatedAt.slice(0, 10) === today) total += p.minutes;
  }
  return total;
}

/** The piece touched most recently, for "pick up where you left off". */
export function lastPiece(): { id: string; progress: PieceProgress } | null {
  const entries = Object.entries(learner().pieces);
  if (entries.length === 0) return null;
  entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
  return { id: entries[0][0], progress: entries[0][1] };
}

// -- imported scores, so they survive a reload -------------------------------

const IMPORTS_KEY = "etude.imports.v1";

export function savedImports(): Lesson[] {
  try {
    const raw = localStorage.getItem(IMPORTS_KEY);
    return raw ? (JSON.parse(raw) as Lesson[]) : [];
  } catch {
    return [];
  }
}

export function rememberImport(lesson: Lesson): void {
  const all = savedImports().filter((l) => l.id !== lesson.id);
  all.push(lesson);
  try {
    localStorage.setItem(IMPORTS_KEY, JSON.stringify(all));
  } catch {
    /* too big for storage, or private mode: it still works this session */
  }
}

export function forgetImport(id: string): void {
  try {
    localStorage.setItem(IMPORTS_KEY, JSON.stringify(savedImports().filter((l) => l.id !== id)));
  } catch {
    /* ignore */
  }
}

/** A stable id for an imported score, from its content rather than the clock. */
export function stableId(lesson: Lesson): string {
  let h = 2166136261;
  const text = lesson.title + "|" + lesson.steps.map((s) => s.midi.join(",") + ":" + s.beats).join(";");
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `import-${(h >>> 0).toString(36)}`;
}
