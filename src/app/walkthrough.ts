import { learner, save } from "../lesson/progress";

/**
 * A first-visit walkthrough: the firefly says one thing about each screen
 * the first time the learner lands on it, then gets out of the way. Not a
 * wizard, not a tour with arrows — one sentence, one button.
 */

const SAY: Record<string, string> = {
  home: "Hello. I'm the firefly. Pick a study from the shelf, or bring a song of your own, and I'll show you the way.",
  library: "Three studies live here to start on. Drop any MusicXML or MIDI file on the shelf and it becomes a piece of yours.",
  piece: "A piece is learned in phrases. Play one clean three times and the next one opens. Stars show how each phrase went.",
  play: "The river shows the next key. The book fills in as you play. A wrong note glows red on the key you actually pressed.",
  tune: "Check the microphone here first. Play anything and I'll name what I hear. Drag the slider if I hear too much or too little.",
  done: "Every run earns ✦. Three clean runs master a phrase. Come back tomorrow and the streak grows.",
};

let mount: HTMLElement | null = null;

export function mountWalkthrough(el: HTMLElement): void {
  mount = el;
}

export function showWalkthrough(screen: string): void {
  if (!mount) return;
  const text = SAY[screen];
  const seen = (learner().walkthrough ??= []);
  if (!text || seen.includes(screen)) {
    mount.hidden = true;
    return;
  }

  mount.replaceChildren();
  const card = document.createElement("div");
  card.className = "walk-card";
  const pip = document.createElement("span");
  pip.className = "guide-pip";
  const p = document.createElement("p");
  p.className = "guide-say";
  p.textContent = text;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "brass-btn is-small";
  btn.textContent = "Got it";
  btn.addEventListener("click", () => {
    seen.push(screen);
    save();
    mount!.hidden = true;
  });
  card.append(pip, p, btn);
  mount.appendChild(card);
  mount.hidden = false;
}
