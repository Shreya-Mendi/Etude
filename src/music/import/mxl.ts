/**
 * Minimal ZIP reader for compressed MusicXML (.mxl).
 *
 * MuseScore, Finale and Sibelius all export .mxl by default, which is a ZIP
 * containing the real .musicxml plus a META-INF/container.xml pointing at it.
 * Rather than pull in a zip dependency we read the central directory by hand
 * and inflate with the platform's own DecompressionStream.
 */

const EOCD_SIG = 0x06054b50;
const SIG_LEN = 4;

interface ZipEntry {
  name: string;
  method: number;
  offset: number; // offset of the local file header
  compressedSize: number;
}

export async function readMxl(buffer: ArrayBuffer): Promise<string> {
  const view = new DataView(buffer);
  const entries = readCentralDirectory(view);

  // container.xml names the score file. Falling back to "first .xml outside
  // META-INF" covers archives written without a proper container.
  let target = entries.find((e) => e.name === "META-INF/container.xml")
    ? await rootFileFrom(view, entries)
    : undefined;

  if (!target) {
    target = entries.find(
      (e) => /\.(musicxml|xml)$/i.test(e.name) && !e.name.startsWith("META-INF/"),
    )?.name;
  }

  if (!target) throw new Error("No score found inside the .mxl archive.");

  const entry = entries.find((e) => e.name === target);
  if (!entry) throw new Error(`Archive lists "${target}" but does not contain it.`);

  return new TextDecoder().decode(await extract(view, entry));
}

async function rootFileFrom(
  view: DataView,
  entries: ZipEntry[],
): Promise<string | undefined> {
  const container = entries.find((e) => e.name === "META-INF/container.xml")!;
  const xml = new TextDecoder().decode(await extract(view, container));
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  return doc.querySelector("rootfile")?.getAttribute("full-path") ?? undefined;
}

function readCentralDirectory(view: DataView): ZipEntry[] {
  // The EOCD sits at the very end, after a variable-length comment, so scan
  // backwards for its signature.
  let eocd = -1;
  const min = Math.max(0, view.byteLength - 0xffff - 22);
  for (let i = view.byteLength - 22; i >= min; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a valid .mxl file (no ZIP directory).");

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(
      new Uint8Array(view.buffer, p + 46, nameLen),
    );
    entries.push({ name, method, offset, compressedSize });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function extract(view: DataView, entry: ZipEntry): Promise<Uint8Array> {
  // The local header repeats the name/extra lengths and they may differ from
  // the central directory's, so re-read them here to find the data start.
  const p = entry.offset;
  if (view.getUint32(p, true) !== 0x04034b50) {
    throw new Error(`Corrupt entry: ${entry.name}`);
  }
  const nameLen = view.getUint16(p + 26, true);
  const extraLen = view.getUint16(p + 28, true);
  const start = p + 30 + nameLen + extraLen;
  const raw = new Uint8Array(view.buffer, start, entry.compressedSize);

  if (entry.method === 0) return raw.slice(); // stored
  if (entry.method !== 8) {
    throw new Error(`Unsupported compression in ${entry.name}.`);
  }

  const stream = new Blob([raw as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export { SIG_LEN };
