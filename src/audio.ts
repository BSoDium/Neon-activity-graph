/**
 * The page's one audio context, and the gesture that unlocks it.
 *
 * Chrome lets a page make sound once the visitor has been active on it at all (`navigator.userActivation.hasBeenActive`, which also carries across a same-site navigation), so a context made later, from a timer, runs. Safari does not: a context made outside a
 * user gesture stays `suspended`, and `resume()` is only honoured INSIDE a gesture handler (`pointerdown`, `pointerup`, `touchend`, `click`, `keydown`: not `pointermove`, not a timer), whatever the page's history. A context made by the start-up or by a hover therefore never
 * runs there. So there is one context for the whole library, made or resumed by the first gesture (with a silent buffer played in it, which iOS also wants) and kept for good; the start-up, the idle flickers and the hum use it and never close it (they cut their own sound by disconnecting it).
 */
type Win = Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext };
const GESTURES = ["pointerdown", "pointerup", "touchend", "mousedown", "click", "keydown"] as const;

let shared: AudioContext | null = null;
let armed = false;

const ctor = (): typeof AudioContext | undefined => (globalThis as unknown as Win).AudioContext ?? (globalThis as unknown as Win).webkitAudioContext;
const activation = () => (navigator as Navigator & { userActivation?: { hasBeenActive: boolean; isActive: boolean } }).userActivation;

/** The shared context, made if it is not there (it may be `suspended`: see `running`). */
function make(): AudioContext | null {
  if (shared && shared.state !== "closed") return shared;
  const AC = ctor();
  if (!AC) return null;
  try {
    shared = new AC();
  } catch {
    return (shared = null);
  }
  // (Safari takes a running context to `interrupted` for a call or another tab's sound, and it needs the next gesture again)
  shared.addEventListener?.("statechange", () => {
    if (shared && shared.state !== "running" && shared.state !== "closed") arm();
  });
  return shared;
}

/** Runs in a gesture: makes the context if need be, resumes it, and plays one silent sample (what iOS counts as starting a sound). Once it runs the listeners are let go. */
function unlock(): void {
  const c = make();
  if (!c) return disarm();
  try {
    const s = c.createBufferSource();
    s.buffer = c.createBuffer(1, 1, 22050);
    s.connect(c.destination);
    s.start(0);
  } catch {
    /* (nothing to play with: resume() does the work) */
  }
  void c
    .resume()
    .then(() => c.state === "running" && disarm())
    .catch(() => {});
}

function arm(): void {
  if (armed || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  armed = true;
  for (const t of GESTURES) window.addEventListener(t, unlock, { capture: true, passive: true });
}

function disarm(): void {
  if (!armed) return;
  armed = false;
  if (typeof window.removeEventListener !== "function") return;
  for (const t of GESTURES) window.removeEventListener(t, unlock, { capture: true });
}

/**
 * Listens for the first gesture (call it as early as possible: a gesture made before it is lost), and tries at once if the page is inside one (Safari 16.4 and later say so: `userActivation.isActive`, for a graph that is built a moment after a click).
 * Does nothing where there is no Web Audio.
 */
export function armAudio(): void {
  if (!ctor()) return;
  if (shared?.state === "running") return;
  arm();
  if (activation()?.isActive) unlock();
}

/** The shared context if it is running now, else null: the sound that has to be there in the moment (a hum under the pointer) asks this and is silent when it is `null`. */
export function runningContext(): AudioContext | null {
  armAudio();
  return shared && shared.state === "running" ? shared : null;
}

/**
 * The shared context, running, waiting a moment for it (the start-up, which wants its sound in step with its picture): null when the browser does not let the page make sound (yet), and then nothing else changes. Where the visitor has been active already (Chrome) it is
 * made and resumed here; where not, or where the browser wants a gesture (Safari), it is the gesture's job and this stays silent until one has come.
 */
export async function awaitContext(ms = 300): Promise<AudioContext | null> {
  armAudio();
  if (shared?.state === "running") return shared;
  if (activation()?.hasBeenActive === false) return null;
  const c = make();
  if (!c) return null;
  try {
    await Promise.race([c.resume(), new Promise((r) => setTimeout(r, ms))]);
  } catch {
    return null;
  }
  return c.state === "running" ? c : null;
}

/** The context as it is, whatever its state: for a click handler (`cling`), which is inside a gesture and may make and resume it. */
export function gestureContext(): AudioContext | null {
  const c = make();
  if (c && c.state !== "running") void c.resume().catch(() => {});
  return c;
}
