import type { Lesson } from "../lessons";
import { readMxl } from "./mxl";
import { parseMusicXml, type ImportOptions } from "./musicxml";
import { parseMidi } from "./midi";

export type { ImportOptions } from "./musicxml";

/**
 * Turn a score the learner already has into a lesson.
 *
 * This is the feature the whole idea rests on: no bundled catalogue can cover
 * the song actually stuck in someone's head, and shipping transcriptions of
 * in-copyright music is exactly what a licensing regime prevents. Reading a
 * file the user already owns has neither problem.
 */
export async function importScore(
  file: File,
  options: ImportOptions = {},
): Promise<Lesson> {
  const name = file.name.toLowerCase();
  // "hans-zimmer-cornfield-chase-21091-site.com.mid" → "Hans Zimmer Cornfield Chase"
  const fallbackTitle = file.name
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\d{3,}\b/g, "")
    .replace(/\b[a-z0-9]+\.(com|net|org)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const opts = { ...options, fallbackTitle };

  if (name.endsWith(".mxl")) {
    return parseMusicXml(await readMxl(await file.arrayBuffer()), opts);
  }
  if (name.endsWith(".musicxml") || name.endsWith(".xml")) {
    return parseMusicXml(await file.text(), opts);
  }
  if (name.endsWith(".mid") || name.endsWith(".midi")) {
    return parseMidi(await file.arrayBuffer(), opts);
  }

  throw new Error(
    "Unsupported file. Étude reads MusicXML (.musicxml, .mxl) and MIDI (.mid).",
  );
}

export const ACCEPTED_EXTENSIONS = ".musicxml,.mxl,.xml,.mid,.midi";
