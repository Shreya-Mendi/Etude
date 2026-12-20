/**
 * A hash router with no dependencies.
 *
 * Screens are sections with a `data-screen` name. The router shows one,
 * hides the rest, and tells whoever is listening. Hash routes mean the app
 * is still a single static file you can open from disk.
 */

export interface Route {
  screen: string;
  params: string[];
}

type Listener = (route: Route, previous: Route | null) => void;

const listeners: Listener[] = [];
let current: Route | null = null;

export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  return { screen: parts[0] || "home", params: parts.slice(1).map(decodeURIComponent) };
}

export function go(path: string): void {
  const target = `#/${path.replace(/^\/+/, "")}`;
  if (location.hash === target) {
    apply();
  } else {
    location.hash = target;
  }
}

export function onRoute(fn: Listener): void {
  listeners.push(fn);
}

export function route(): Route {
  return current ?? parse(location.hash);
}

function apply(): void {
  const previous = current;
  current = parse(location.hash);

  for (const el of document.querySelectorAll<HTMLElement>("[data-screen]")) {
    const match = el.dataset.screen === current.screen;
    if (match) {
      el.hidden = false;
      // Restart the entrance animation.
      el.classList.remove("is-entering");
      void el.offsetWidth;
      el.classList.add("is-entering");
    } else {
      el.hidden = true;
    }
  }
  document.body.dataset.at = current.screen;
  window.scrollTo({ top: 0 });
  for (const fn of listeners) fn(current, previous);
}

export function startRouter(): void {
  window.addEventListener("hashchange", apply);
  apply();
}
