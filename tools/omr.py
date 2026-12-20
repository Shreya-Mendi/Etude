#!/usr/bin/env python3
"""
Sheet music image -> MusicXML, for importing into Étude.

Wraps oemer (end-to-end OMR, ONNX) and does the two things it doesn't:
upscales low-resolution input, and reports honestly on what came out so you
know how much to distrust it.

    npm run omr scores/my-score.png

OMR is not magic. Expect to correct the result in MuseScore before trusting
it as a lesson — the output is a starting point, not an answer. If you can get
a real MusicXML or MIDI export of the piece instead, always do that: it is
exact and this never will be.
"""

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
VENV_PY = HERE / ".venv" / "bin" / "python"

# oemer ships a console script but no __main__, so `python -m oemer` fails.
# We can't use the console script either: its shebang hardcodes the absolute
# path of the venv at creation time, so it breaks if the venv is ever moved.
# Calling the entry point through the venv's own interpreter avoids both.
ENTRY = "import sys; from oemer.ete import main; sys.exit(main())"

# oemer wants roughly 300 DPI. Below this staff lines blur together and note
# heads stop being separable, so we upscale rather than fail quietly.
MIN_WIDTH = 1800


def ensure_resolution(src: Path) -> Path:
    """Upscale small images. Returns the path actually handed to oemer."""
    try:
        from PIL import Image
    except ImportError:
        print("! Pillow not available; skipping the upscale check.")
        return src

    with Image.open(src) as img:
        width, height = img.size
        if width >= MIN_WIDTH:
            print(f"  resolution {width}x{height} — fine")
            return src

        scale = MIN_WIDTH / width
        target = (MIN_WIDTH, int(height * scale))
        print(f"  resolution {width}x{height} is low for OMR; upscaling to "
              f"{target[0]}x{target[1]} (x{scale:.1f})")
        print("  NOTE: upscaling recovers nothing that wasn't captured. A "
              "higher-resolution\n        original will give substantially "
              "better results.")

        out = src.with_name(f"{src.stem}.upscaled.png")
        img.convert("RGB").resize(target, Image.LANCZOS).save(out)
        return out


def summarise(xml_path: Path) -> None:
    """Print what was actually recognised, so the result can be sanity-checked."""
    import xml.etree.ElementTree as ET

    try:
        root = ET.parse(xml_path).getroot()
    except ET.ParseError as exc:
        print(f"! Output is not valid XML: {exc}")
        return

    measures = root.findall(".//measure")
    notes = root.findall(".//note")
    pitched = [n for n in notes if n.find("pitch") is not None]
    rests = len(notes) - len(pitched)

    print(f"\n  {len(measures)} measures, {len(pitched)} notes, {rests} rests")

    if pitched:
        def midi(note):
            steps = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
            p = note.find("pitch")
            step = (p.findtext("step") or "C").upper()
            octave = int(p.findtext("octave") or 4)
            alter = int(p.findtext("alter") or 0)
            return (octave + 1) * 12 + steps.get(step, 0) + alter

        values = [midi(n) for n in pitched]
        print(f"  range: MIDI {min(values)}–{max(values)}")

    if not measures or not pitched:
        print("\n! Nothing usable was recognised. This is normal for low-"
              "resolution or\n  photographed scores. Try a cleaner scan, or "
              "export MusicXML directly\n  from your notation program.")


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2

    src = Path(sys.argv[1]).resolve()
    if not src.exists():
        print(f"! No such file: {src}")
        return 1

    if not VENV_PY.exists():
        print("! OMR environment missing. Recreate it with:\n"
              "    python3 -m venv tools/.venv && tools/.venv/bin/pip install oemer")
        return 1

    out_dir = src.parent
    print(f"Reading {src.name}")
    image = ensure_resolution(src)

    print("\nRunning OMR. First run downloads ~100MB of models and takes "
          "several minutes.\n")
    result = subprocess.run(
        [str(VENV_PY), "-c", ENTRY, str(image), "-o", str(out_dir),
         "--save-cache"],
        cwd=out_dir,
    )

    if result.returncode != 0:
        print(f"\n! oemer exited with code {result.returncode}")
        return result.returncode

    produced = out_dir / f"{image.stem}.musicxml"
    if not produced.exists():
        candidates = sorted(out_dir.glob("*.musicxml"),
                            key=lambda p: p.stat().st_mtime, reverse=True)
        if not candidates:
            print("\n! oemer finished but produced no MusicXML.")
            return 1
        produced = candidates[0]

    print(f"\nWrote {produced}")
    summarise(produced)
    print(f"\nNext: open Étude, drop {produced.name} on the shelf.")
    print("Correct it in MuseScore first if the summary above looks wrong.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
