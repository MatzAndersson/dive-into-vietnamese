import { test, after } from "node:test";
import assert from "node:assert/strict";
import { AudioPlaybackController } from "../src/features/lessons/audioPlayback.ts";

const originalAudio = globalThis.Audio;
const clips = [];
class FakeAudio {
  constructor() { clips.push(this); }
  play() { return new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; }); }
  pause() { this.paused = true; }
  removeAttribute() { this.src = ""; }
  load() {}
}
globalThis.Audio = FakeAudio;
after(() => { globalThis.Audio = originalAudio; });

test("switching clips stops the previous clip and ignores its late failure", async () => {
  const states = [];
  const controller = new AudioPlaybackController((state) => states.push(state));
  controller.play("word", "word.mp3");
  const first = clips.at(-1);
  controller.play("example", "example.mp3");
  const second = clips.at(-1);
  assert.equal(first.paused, true);
  assert.equal(first.src, "");
  first.reject(new Error("interrupted"));
  await Promise.resolve();
  assert.deepEqual(states.at(-1), { playing: "example", error: null });
  second.onended();
  assert.deepEqual(states.at(-1), { playing: null, error: null });
});

test("playback failures are reported and retry and stop work", async () => {
  const states = [];
  const controller = new AudioPlaybackController((state) => states.push(state));
  controller.play("word", "word.mp3");
  clips.at(-1).reject(new Error("failed"));
  await Promise.resolve();
  assert.deepEqual(states.at(-1), { playing: null, error: "word" });
  controller.play("word", "word.mp3");
  const retry = clips.at(-1);
  controller.play("word", "word.mp3");
  assert.equal(retry.paused, true);
  assert.deepEqual(states.at(-1), { playing: null, error: null });
});
