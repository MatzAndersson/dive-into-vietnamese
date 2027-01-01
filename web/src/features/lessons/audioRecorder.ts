const maxBytes = 2 * 1024 * 1024;
const candidates = ["audio/webm;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm"];

export function recordingFormat(type: string) {
  const [mime, ...parameters] = type.toLowerCase().split(";").map(value => value.trim());
  const codecs = parameters.filter(value => /^codecs\s*=/.test(value));
  const codec = codecs[0]?.split("=")[1]?.trim().replace(/^"|"$/g, "");
  if (codecs.length > 1) return;
  if (mime === "audio/webm" && (!codecs.length || codec === "opus"))
    return { contentType: mime, extension: ".webm" } as const;
  if (mime === "audio/mp4" && (!codecs.length || /^mp4a\.40\.(2|5|29)$/.test(codec)))
    return { contentType: mime, extension: ".m4a" } as const;
}

export type Recording = NonNullable<ReturnType<typeof recordingFormat>> & { blob: Blob };
export type AcceptRecording = (clip: Recording) => Promise<void>;

type Failure = "insecure" | "unsupported" | "busy" | "denied" | "unavailable" |
  "interrupted" | "empty" | "oversized" | "failed";
export type RecorderState =
  | { phase: "idle" | "requesting" }
  | { phase: "recording" | "stopping"; elapsed: number }
  | { phase: "preview" | "accepting" | "retry" | "busy"; clip: Recording; url: string }
  | { phase: "error"; error: Failure };

// One microphone across recorder instances on the page, including pending prompts.
let microphoneOwner: symbol | undefined;

export function createAudioRecorder(notify: (state: RecorderState) => void) {
  let state: RecorderState = { phase: "idle" };
  let release = () => {};
  let stop = () => {};

  function update(next: RecorderState) {
    state = next;
    notify(next);
  }

  function clear() {
    release();
    release = stop = () => {};
    if ("url" in state) URL.revokeObjectURL(state.url);
    state = { phase: "idle" };
  }

  function fail(error: Failure) {
    clear();
    update({ phase: "error", error });
  }

  async function start(limit: number) {
    if (!["idle", "error", "preview", "retry", "busy"].includes(state.phase)) return;
    if (microphoneOwner) {
      if ("url" in state) update({ ...state, phase: "busy" });
      else fail("busy");
      return;
    }
    clear();
    if (!globalThis.isSecureContext) return fail("insecure");
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder?.isTypeSupported)
      return fail("unsupported");
    const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) return fail("unsupported");

    const owner = Symbol();
    microphoneOwner = owner;
    let cancelled = false;
    release = () => { cancelled = true; };
    update({ phase: "requesting" });

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: { ideal: 1 } }, video: false });
    } catch (error) {
      microphoneOwner = undefined;
      if (!cancelled) fail(error instanceof DOMException && error.name === "NotAllowedError" ? "denied" : "unavailable");
      return;
    }

    const tracks = stream.getTracks();
    const listeners = new AbortController();
    const { signal } = listeners;
    let timer: ReturnType<typeof setTimeout>;
    let clock: ReturnType<typeof setInterval>;
    let recorder: MediaRecorder | undefined;

    function stopCapture() {
      if (microphoneOwner !== owner) return true;
      clearTimeout(timer);
      clearInterval(clock);
      try {
        if (recorder && recorder.state !== "inactive") recorder.stop();
        return true;
      } catch {
        return false;
      } finally {
        tracks.forEach(track => track.stop());
        microphoneOwner = undefined;
      }
    }

    if (cancelled) {
      stopCapture();
      return;
    }
    release = () => {
      listeners.abort();
      stopCapture();
    };

    try {
      if (!tracks.length || tracks.some(track => track.readyState === "ended")) return fail("unavailable");
      const media = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 96000 });
      recorder = media;
      const chunks: Blob[] = [];
      let size = 0;
      let output = "";
      const interrupted = () => fail("interrupted");
      tracks.forEach(track => track.addEventListener("ended", interrupted, { signal }));
      media.addEventListener("error", interrupted, { signal });
      media.addEventListener("dataavailable", ({ data }) => {
        if (!data.size) return;
        size += data.size;
        if (size > maxBytes) return fail("oversized");
        if (data.type) {
          const format = recordingFormat(data.type);
          if (!format || (output && recordingFormat(output)?.contentType !== format.contentType))
            return fail("unsupported");
          output = data.type;
        }
        chunks.push(data);
      }, { signal });
      media.addEventListener("stop", () => {
        if (state.phase !== "stopping") return interrupted();
        if (!size) return fail("empty");
        const type = output || media.mimeType;
        const format = recordingFormat(type);
        if (!format || (media.mimeType && recordingFormat(media.mimeType)?.contentType !== format.contentType))
          return fail("unsupported");
        const blob = new Blob(chunks, { type });
        clear();
        update({ phase: "preview", clip: { ...format, blob }, url: URL.createObjectURL(blob) });
      }, { signal });

      media.start();
      const started = performance.now();
      const elapsed = () => Math.min(limit, Math.floor((performance.now() - started) / 1000));
      stop = () => {
        if (signal.aborted || state.phase !== "recording") return;
        update({ phase: "stopping", elapsed: elapsed() });
        if (!stopCapture()) fail("failed");
      };
      timer = setTimeout(stop, limit * 1000);
      clock = setInterval(() => {
        if (!signal.aborted && state.phase === "recording")
          update({ phase: "recording", elapsed: elapsed() });
      }, 1000);
      update({ phase: "recording", elapsed: 0 });
    } catch {
      fail("failed");
    }
  }

  async function accept(callback: AcceptRecording) {
    if (!("clip" in state) || state.phase === "accepting") return;
    const pending = { ...state, phase: "accepting" } as const;
    update(pending);
    try {
      await callback(pending.clip);
    } catch {
      if (state === pending) update({ ...pending, phase: "retry" });
      return;
    }
    if (state !== pending) return;
    clear();
    notify(state);
  }

  function cancel() {
    if (state.phase === "accepting") return;
    clear();
    notify(state);
  }

  return { start, stop: () => stop(), accept, dispose: clear, cancel };
}
