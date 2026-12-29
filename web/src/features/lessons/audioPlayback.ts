export type AudioPlaybackState = { playing: string | null; error: string | null };

export class AudioPlaybackController {
  private audio: HTMLAudioElement | null = null;
  private current: string | null = null;
  private update: (state: AudioPlaybackState) => void;

  constructor(update: (state: AudioPlaybackState) => void) {
    this.update = update;
  }

  stop() {
    const audio = this.audio;
    this.audio = null;
    this.current = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    this.update({ playing: null, error: null });
  }

  play(id: string, url: string) {
    if (this.current === id) {
      this.stop();
      return;
    }
    this.stop();
    const audio = new Audio();
    this.audio = audio;
    this.current = id;
    this.update({ playing: id, error: null });
    const fail = () => {
      if (this.audio !== audio) return;
      this.stop();
      this.update({ playing: null, error: id });
    };
    audio.onended = () => {
      if (this.audio === audio) this.stop();
    };
    audio.onerror = fail;
    audio.src = url;
    try {
      void audio.play().catch(fail);
    } catch {
      fail();
    }
  }
}
