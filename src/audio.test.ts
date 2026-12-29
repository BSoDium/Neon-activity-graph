import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A context that behaves as Safari's does: made suspended, and `resume()` only works while a gesture is being handled. */
let inGesture = false;
const made: FakeContext[] = [];
class FakeContext {
  state: "suspended" | "running" | "closed" | "interrupted" = "suspended";
  destination = {};
  listeners: (() => void)[] = [];
  constructor() {
    made.push(this);
  }
  addEventListener(_: string, f: () => void) {
    this.listeners.push(f);
  }
  createBuffer() {
    return {};
  }
  createBufferSource() {
    return { buffer: null, connect() {}, start() {} };
  }
  async resume() {
    if (inGesture) this.state = "running";
  }
}

// (no DOM in this environment: a window that is an event target, and a navigator that has no `userActivation`, as Safari's before 16.4)
const fakeWindow = Object.assign(new EventTarget(), { AudioContext: FakeContext });
const gesture = (type: string) => {
  inGesture = true;
  fakeWindow.dispatchEvent(new Event(type));
  inGesture = false;
};

describe("audio", () => {
  let audio: typeof import("./audio");
  beforeEach(async () => {
    made.length = 0;
    vi.resetModules();
    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("navigator", {});
    audio = await import("./audio");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is silent until a gesture, then runs, with one context for everything", async () => {
    audio.armAudio();
    expect(audio.runningContext()).toBeNull();
    // (a pointer move is no gesture)
    fakeWindow.dispatchEvent(new Event("pointermove"));
    expect(audio.runningContext()).toBeNull();
    gesture("pointerdown");
    await Promise.resolve();
    await Promise.resolve();
    const c = audio.runningContext();
    expect(c).not.toBeNull();
    expect(await audio.awaitContext()).toBe(c);
    expect(made).toHaveLength(1);
  });

  it("does not wait for ever for a context the browser keeps suspended", async () => {
    expect(await audio.awaitContext(10)).toBeNull();
    // (and the gesture that comes later resumes that very context)
    gesture("keydown");
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.runningContext()).toBe(made[0]);
    expect(made).toHaveLength(1);
  });

  it("asks for the next gesture again when the context is interrupted", async () => {
    audio.armAudio();
    gesture("click");
    await Promise.resolve();
    await Promise.resolve();
    const c = audio.runningContext() as unknown as FakeContext;
    expect(c).not.toBeNull();
    c.state = "interrupted";
    c.listeners.forEach((f) => f());
    expect(audio.runningContext()).toBeNull();
    gesture("pointerup");
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.runningContext()).toBe(c);
  });
});
