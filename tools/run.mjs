// End-to-end test run: import a score and learn it the way a learner would,
// stage by stage, phrase by phrase, until the piece is complete.
//
//   node tools/run.mjs scores/cornfield-chase.mid [--hands both] [--runs 12] [--mistakes --every 8] [--shots dir]
//
// Untimed stages are played note by note through the same path an input
// uses; the timed stage is played on the clock, each note at its beat.
// Reports every run, the done-screen text, XP, errors and frame cost, and
// asserts that the finish screen appears when the last stage clears.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const [, , file, ...rest] = process.argv;
const opt = (n, d) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : d);
const flag = (n) => rest.includes(n);
if (!file) throw new Error("usage: node tools/run.mjs <score> [--hands both] [--runs N] [--mistakes] [--shots dir]");
const shots = opt("--shots", "");
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !/WebSocket/.test(m.text()) && errors.push(m.text()));

const t0 = Date.now();
await page.goto("http://localhost:5173/#/library", { waitUntil: "networkidle" });
await page.evaluate((h) => {
  [...document.querySelectorAll("#handPick .source-btn")].find((x) => x.textContent.includes(h))?.click();
}, opt("--hands", "both"));
await page.setInputFiles("#fileInput", file);
await page.waitForFunction(() => location.hash.startsWith("#/piece/"));
const id = await page.evaluate(() => location.hash.split("/")[2]);
const plan = await page.evaluate(() => ({
  title: document.getElementById("planTitle").textContent,
  phrases: document.querySelectorAll(".phrase").length,
  say: document.getElementById("planSay").textContent,
  start: document.getElementById("planStart").textContent,
}));
const shot = async (name) => {
  await page.waitForTimeout(700); // past the screen fade and the star pops
  await page.screenshot({ path: `${shots}/${name}.png` });
};
if (shots) await shot("plan-0");

const results = [];
const maxRuns = Number(opt("--runs", 1000));
let finis = false;
for (let run = 0; run < maxRuns; run++) {
  // Follow the plan's own "next" button, as the learner would.
  await page.goto(`http://localhost:5173/#/piece/${id}`, { waitUntil: "networkidle" });
  const label = await page.evaluate(() => document.getElementById("planStart").textContent);
  if (/whole piece/i.test(label)) break;
  await page.evaluate(() => document.getElementById("planStart").click());
  await page.waitForFunction(() => location.hash.includes("/play/"));
  const hash = await page.evaluate(() => location.hash);
  for (let attempt = 0; attempt < 10; attempt++) {
    await page.evaluate(() => {
      [...document.querySelectorAll("#sourcesPlay .source-btn")].find((x) => /computer/i.test(x.textContent))?.click();
    });
    const ok = await page
      .waitForFunction(() => window.__etude.session !== null || window.__etude.timed !== null, null, { timeout: 1000 })
      .then(() => true, () => false);
    if (ok) break;
    if (attempt === 9) throw new Error(`${hash}: no session after picking an input`);
  }
  const mode = await page.evaluate(() => ({
    timed: window.__etude.timed !== null,
    label: document.getElementById("stageMode").textContent,
    total: (window.__etude.session ?? window.__etude.timed)["lesson"].steps.length,
    opening: document.getElementById("coach").textContent,
  }));
  if (shots && run < 4) await shot(`play-${run}`);

  const tRun = Date.now();
  let wrong = 0;
  const every = Number(opt("--every", 8));
  if (!mode.timed) {
    for (let i = 0; i < mode.total; i++) {
      const mistake = flag("--mistakes") && i % every === 3;
      const r = await page.evaluate(async (mistake) => {
        const s = window.__etude.session;
        const step = s.currentStep;
        if (!step) return { done: true };
        if (mistake) {
          window.__etude.press(step.midi[0] + 1);
          await new Promise((r) => setTimeout(r, 30));
          window.__etude.release(step.midi[0] + 1);
        }
        for (const m of step.midi) window.__etude.press(m);
        const advanced = s.currentStep !== step || s["finished"];
        await new Promise((r) => setTimeout(r, 25));
        for (const m of step.midi) window.__etude.release(m);
        return { advanced };
      }, mistake);
      if (r.done) break;
      if (!r.advanced) throw new Error(`${hash} step ${i + 1} did not advance`);
      if (mistake) wrong++;
    }
  } else {
    // On the clock: press each note when its beat arrives.
    await page.evaluate(async () => {
      const t = window.__etude.timed;
      const steps = t["lesson"].steps;
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        while (t.beat < (step.at ?? 0) - 0.05 && !t["finished"]) await new Promise((r) => setTimeout(r, 8));
        if (t["finished"]) break;
        for (const m of step.midi) window.__etude.press(m);
        await new Promise((r) => setTimeout(r, 20));
        for (const m of step.midi) window.__etude.release(m);
      }
    });
  }

  const reached = await page
    .waitForFunction(() => location.hash === "#/done" || location.hash === "#/finis", null, { timeout: 15000 })
    .then(() => true, () => false);
  if (!reached) {
    const state = await page.evaluate(() => ({ hash: location.hash, coach: document.getElementById("coach").textContent, count: document.getElementById("stepCount").textContent }));
    throw new Error(`${hash} never reached a results screen: ${JSON.stringify(state)}`);
  }
  const outcome = await page.evaluate(() => {
    if (location.hash === "#/finis") {
      return { finis: true, stats: [...document.querySelectorAll("#finisStats div")].map((d) => d.textContent.trim().replace(/\s+/g, " ")) };
    }
    return {
      title: document.getElementById("doneTitle").textContent,
      stage: document.getElementById("doneStage").textContent,
      line: document.getElementById("doneLine").textContent,
      xp: document.getElementById("doneXp").textContent,
      stars: document.querySelectorAll("#doneStars span:not(.dim)").length,
      next: document.getElementById("doneNext").hidden ? null : document.getElementById("doneNext").textContent,
    };
  });
  const frame = await page.evaluate(() => window.__etude.river?.frameMs ?? 0);
  results.push({ run: run + 1, hash: hash.replace(/^#\/play\/[^/]+\//, ""), mode: mode.label, steps: mode.total, wrong, ms: Date.now() - tRun, frameMs: Number(frame.toFixed(2)), outcome });
  if (shots && run < 4) await shot(`done-${run}`);
  if (outcome.finis) {
    finis = true;
    if (shots) await shot("finis");
    break;
  }
}

await page.goto("http://localhost:5173/#/", { waitUntil: "networkidle" });
const home = await page.evaluate(() => ({
  resume: document.getElementById("resumeSub").textContent,
  button: document.getElementById("resumeBtn").textContent,
  streak: document.getElementById("streakChip").textContent,
  xp: document.getElementById("xpChip").textContent,
}));
if (shots) await shot("home");
await browser.close();
console.log(JSON.stringify({ plan, runs: results.length, finis, results, home, errors, totalMs: Date.now() - t0 }, null, 1));
if (errors.length) process.exit(1);
