// Headless screenshots of the running dev server, so a screen can be judged at
// laptop size regardless of how small the in-app browser pane is.
//
//   node tools/shot.mjs "#/play/ode-to-joy/0" out.png [--night] [--keys ddfg] [--w 1280] [--h 900]
//
// --keys presses computer-keyboard notes (A–L white, W–P black) after picking
// the "computer keys" input, so the stage can be captured mid-phrase.
import { chromium } from "playwright";

const [, , route = "#/", out = "shot.png", ...rest] = process.argv;
const flag = (name) => rest.includes(name);
const opt = (name, d) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : d);

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: Number(opt("--w", 1280)), height: Number(opt("--h", 900)) },
  deviceScaleFactor: 1,
});
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/WebSocket/.test(m.text()) && errors.push(m.text()));
await page.addInitScript((theme) => {
  try {
    const raw = localStorage.getItem("etude.learner.v1");
    const l = raw ? JSON.parse(raw) : {};
    l.theme = theme;
    localStorage.setItem("etude.learner.v1", JSON.stringify(l));
  } catch {}
}, flag("--night") ? "night" : "light");
// --file path.mid imports a score first (right hand by default; --hands both).
const file = opt("--file", "");
if (file) {
  await page.goto("http://localhost:5173/#/library", { waitUntil: "networkidle" });
  const hands = opt("--hands", "right");
  await page.evaluate((h) => {
    const b = [...document.querySelectorAll("#handPick .source-btn")].find((x) => x.textContent.includes(h));
    b && b.click();
  }, hands);
  await page.setInputFiles("#fileInput", file);
  await page.waitForTimeout(1200);
  const id = await page.evaluate(() => location.hash.split("/")[2]);
  // --unlock marks every phrase mastered so any phrase can be opened.
  if (flag("--unlock")) {
    await page.evaluate((id) => {
      const l = JSON.parse(localStorage.getItem("etude.learner.v1") || "{}");
      l.pieces ??= {};
      const phrases = {};
      for (let i = 0; i < 200; i++) phrases[i] = { attempts: 3, cleanRuns: 3, bestAccuracy: 1, stars: 3 };
      l.pieces[id] = { phrases, lastPhrase: 0, minutes: 0, updatedAt: new Date().toISOString() };
      localStorage.setItem("etude.learner.v1", JSON.stringify(l));
    }, id);
    await page.reload({ waitUntil: "networkidle" }); // the app caches the learner in memory
  }
  if (route.includes("{id}")) {
    await page.goto(`http://localhost:5173/${route.replace("{id}", id)}`, { waitUntil: "networkidle" });
  }
} else {
  await page.goto(`http://localhost:5173/${route}`, { waitUntil: "networkidle" });
}
await page.waitForTimeout(800);

const keys = opt("--keys", "");
if (keys || flag("--input")) {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll(".source-btn")].find((b) => /computer/i.test(b.textContent || ""));
    btn && btn.click();
  });
  await page.waitForTimeout(400);
  for (const k of keys) {
    await page.keyboard.down(k);
    await page.waitForTimeout(120);
    await page.keyboard.up(k);
    await page.waitForTimeout(160);
  }
  await page.waitForTimeout(900);
}
if (flag("--hold")) {
  // Hold a wrong note so the red key and the verdict show.
  await page.keyboard.down(opt("--hold", "a"));
  await page.waitForTimeout(300);
}
const evalExpr = opt("--eval", "");
if (evalExpr) console.log(JSON.stringify(await page.evaluate(evalExpr), null, 1));
await page.screenshot({ path: out, fullPage: flag("--full") });
await browser.close();
if (errors.length) console.log("page errors:", errors);
console.log(`saved ${out}`);
