import test from "node:test";
import assert from "node:assert/strict";
import { createAudioRecorder, recordingFormat } from "../src/features/lessons/audioRecorder.ts";

const opus = "audio/webm;codecs=opus";
const aac = "audio/mp4;codecs=mp4a.40.2";

function setup(t, supported = [opus, aac]) {
  const track = Object.assign(new EventTarget(), { stop: t.mock.fn() });
  const stream = { getTracks: () => [track] };
  const getUserMedia = t.mock.fn(async () => stream);
  const revoke = t.mock.method(URL, "revokeObjectURL");
  let media;
  class Recorder extends EventTarget {
    static isTypeSupported(type) { return supported.includes(type); }
    constructor(input, options) {
      super();
      assert.equal(input, stream);
      assert.equal(options.audioBitsPerSecond, 96000);
      this.mimeType = options.mimeType;
      media = this;
    }
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; }
    data(size, type = this.mimeType) {
      const data = new Blob([new Uint8Array(size)], { type });
      this.dispatchEvent(Object.assign(new Event("dataavailable"), { data }));
    }
    finish() { this.dispatchEvent(new Event("stop")); }
  }
  globalThis.isSecureContext = true;
  globalThis.MediaRecorder = Recorder;
  navigator.mediaDevices = { getUserMedia };
  const states = [];
  const controller = createAudioRecorder(state => states.push(state));
  t.after(() => {
    controller.dispose();
    delete navigator.mediaDevices;
    delete globalThis.MediaRecorder;
    delete globalThis.isSecureContext;
  });
  return { controller, track, stream, getUserMedia, revoke, states,
    state: () => states.at(-1), media: () => media };
}

test("only compatible containers and declared codecs are accepted", () => {
  assert.equal(recordingFormat('audio/webm; codecs="opus"').extension, ".webm");
  assert.equal(recordingFormat(aac).extension, ".m4a");
  for (const type of ["audio/ogg", "audio/mp4;codecs=opus", "audio/webm;codecs=vorbis", "video/webm"])
    assert.equal(recordingFormat(type), undefined);
});

test("secure context and support are checked before permission", async t => {
  const r = setup(t, []);
  globalThis.isSecureContext = false;
  await r.controller.start(15);
  assert.equal(r.state().error, "insecure");
  globalThis.isSecureContext = true;
  await r.controller.start(15);
  assert.equal(r.state().error, "unsupported");
  assert.equal(r.getUserMedia.mock.callCount(), 0);
});

for (const seconds of [15, 60]) {
  test(`stops at ${seconds}s and waits for the final chunk and stop`, async t => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const r = setup(t, [aac]);
    await r.controller.start(seconds);
    assert.equal(r.media().mimeType, aac);
    assert.deepEqual(r.getUserMedia.mock.calls[0].arguments[0], {
      audio: { channelCount: { ideal: 1 } }, video: false
    });
    r.media().data(2);
    t.mock.timers.tick(seconds * 1000 - 1);
    assert.equal(r.state().phase, "recording");
    t.mock.timers.tick(1);
    assert.equal(r.track.stop.mock.callCount(), 1);
    r.media().data(2097150);
    assert.equal(r.state().phase, "stopping");
    r.media().finish();
    assert.equal(r.state().clip.blob.size, 2097152);
    assert.equal(r.state().clip.contentType, "audio/mp4");
    assert.equal(r.state().clip.extension, ".m4a");
    r.controller.dispose();
    assert.equal(r.revoke.mock.callCount(), 1);
  });
}

test("cancelled permission still reserves the microphone until the late grant is released", async t => {
  const r = setup(t);
  const pending = Promise.withResolvers();
  r.getUserMedia.mock.mockImplementationOnce(() => pending.promise);
  const request = r.controller.start(15);
  assert.equal(r.state().phase, "requesting");
  await r.controller.start(15);
  r.controller.cancel();
  const other = createAudioRecorder(state => assert.equal(state.error, "busy"));
  await other.start(60);
  assert.equal(r.getUserMedia.mock.callCount(), 1);
  pending.resolve(r.stream);
  await request;
  assert.equal(r.track.stop.mock.callCount(), 1);
  assert.equal(r.state().phase, "idle");
  await r.controller.start(15);
  assert.equal(r.state().phase, "recording");
});

test("denial, device loss, recorder error and unmount release the session", async t => {
  const r = setup(t);
  r.getUserMedia.mock.mockImplementationOnce(async () => { throw new DOMException("", "NotAllowedError"); });
  await r.controller.start(15);
  assert.equal(r.state().error, "denied");
  await r.controller.start(15);
  r.track.dispatchEvent(new Event("ended"));
  assert.equal(r.state().error, "interrupted");
  await r.controller.start(15);
  r.media().dispatchEvent(new Event("error"));
  assert.equal(r.state().error, "interrupted");
  await r.controller.start(15);
  r.controller.dispose();
  const count = r.states.length;
  r.media().finish();
  assert.equal(r.states.length, count);
  assert.equal(r.track.stop.mock.callCount(), 3);
});

test("re-record revokes the old preview and disposal ignores pending acceptance", async t => {
  const r = setup(t);
  for (let take = 0; take < 2; take++) {
    await r.controller.start(15);
    assert.equal(r.revoke.mock.callCount(), take);
    r.controller.stop();
    r.media().data(5);
    r.media().finish();
  }
  const pending = Promise.withResolvers();
  const saving = r.controller.accept(() => pending.promise);
  r.controller.dispose();
  const count = r.states.length;
  pending.reject(new Error());
  await saving;
  assert.equal(r.states.length, count);
  assert.equal(r.revoke.mock.callCount(), 2);
});

test("rejects empty, oversized and incompatible output", async t => {
  const r = setup(t);
  for (const [size, type, error] of [[0, opus, "empty"], [2097153, opus, "oversized"], [1, "audio/ogg", "unsupported"]]) {
    await r.controller.start(15);
    r.controller.stop();
    r.media().data(size, type);
    r.media().finish();
    assert.equal(r.state().error, error);
  }
});

test("stale events cannot replace a take, acceptance retries reuse the preview", async t => {
  const r = setup(t);
  const c = r.controller;
  await c.start(15);
  const stale = r.media();
  c.stop();
  c.cancel();
  await c.start(15);
  stale.data(10);
  stale.finish();
  c.stop();
  c.stop();
  r.media().data(3);
  r.media().finish();
  const { url, clip } = r.state();
  assert.equal(clip.blob.size, 3);
  const pending = c.accept(async () => { throw new Error(); });
  assert.equal(r.state().phase, "accepting");
  const save = t.mock.fn(async () => {});
  await c.accept(save);
  await pending;
  assert.equal(r.state().phase, "retry");
  assert.equal(r.state().url, url);
  await c.accept(save);
  assert.equal(save.mock.calls[0].arguments[0], clip);
  assert.deepEqual(r.state(), { phase: "idle" });
  assert.equal(r.revoke.mock.calls[0].arguments[0], url);
  await c.start(15);
  c.stop();
  r.media().data(4);
  r.media().finish();
  c.cancel();
  assert.equal(save.mock.callCount(), 1);
  assert.equal(r.revoke.mock.callCount(), 2);
});

test("a replacement can be cancelled, discarded or retried without losing the accepted clip", async t => {
  const r = setup(t);
  const c = r.controller;
  let accepted;
  const save = async clip => { accepted = clip; };
  async function preview() {
    await c.start(15);
    c.stop();
    r.media().data(5);
    r.media().finish();
    return r.state();
  }

  const first = await preview();
  await c.accept(save);
  await c.start(15);
  c.cancel();
  assert.equal(r.state().phase, "idle");
  const discarded = await preview();
  c.cancel();
  assert.equal(r.revoke.mock.calls[1].arguments[0], discarded.url);
  assert.equal(accepted, first.clip);

  const replacement = await preview();
  await c.accept(async () => { throw new Error(); });
  assert.equal(accepted, first.clip);
  assert.deepEqual(r.state(), { ...replacement, phase: "retry" });
  assert.equal(r.revoke.mock.callCount(), 2);
  await c.accept(save);
  assert.equal(accepted, replacement.clip);
  assert.equal(r.revoke.mock.calls[2].arguments[0], replacement.url);
  assert.deepEqual(r.state(), { phase: "idle" });
});
