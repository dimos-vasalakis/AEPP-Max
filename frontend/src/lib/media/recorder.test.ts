import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRecorder } from "./recorder";

/** A microphone and MediaRecorder the tests control. */
function fakeMedia() {
  const tracks: { stopped: boolean }[] = [];
  const pending: ((s: MediaStream) => void)[] = [];
  const options: unknown[] = [];
  let failConstructor = false;
  class FakeRecorder {
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    constructor(_stream: MediaStream, opts: unknown) {
      if (failConstructor) throw new DOMException("no", "NotSupportedError");
      options.push(opts);
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["sound"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn(
        () =>
          new Promise<MediaStream>((resolve) => {
            pending.push(resolve);
          }),
      ),
    },
  });
  /** The student allows the microphone: every waiting request gets a stream. */
  function allow() {
    for (const resolve of pending.splice(0)) {
      const track = { stopped: false, stop: () => (track.stopped = true) };
      tracks.push(track);
      resolve({ getTracks: () => [track] } as unknown as MediaStream);
    }
  }
  return {
    tracks,
    options,
    allow,
    failConstructor: () => (failConstructor = true),
    getUserMedia: () => navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>,
  };
}

describe("createRecorder", () => {
  let media: ReturnType<typeof fakeMedia>;
  const events = { audio: vi.fn(async () => {}), error: vi.fn(), state: vi.fn(), seconds: vi.fn() };
  const make = () =>
    createRecorder({
      onAudio: events.audio,
      onError: events.error,
      onState: events.state,
      onSeconds: events.seconds,
    });

  beforeEach(() => {
    vi.useFakeTimers();
    media = fakeMedia();
    Object.values(events).forEach((f) => f.mockClear());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks for the microphone once when tapped twice before it opens", async () => {
    const rec = make();
    const first = rec.start();
    const second = rec.start();
    media.allow();
    await Promise.all([first, second]);
    expect(media.getUserMedia()).toHaveBeenCalledTimes(1);
  });

  it("records speech at a bitrate that fits two minutes in the upload", async () => {
    const rec = make();
    const started = rec.start();
    media.allow();
    await started;
    expect(media.options).toEqual([{ audioBitsPerSecond: 64000 }]);
  });

  it("closes a microphone that opens after the recording was cancelled", async () => {
    const rec = make();
    const started = rec.start();
    rec.cancel();
    media.allow();
    await started;
    expect(media.tracks.map((t) => t.stopped)).toEqual([true]);
    expect(events.state).not.toHaveBeenCalledWith("recording");
  });

  it("closes the microphone and says so when recording can't start", async () => {
    media.failConstructor();
    const rec = make();
    const started = rec.start();
    media.allow();
    await started;
    expect(media.tracks.map((t) => t.stopped)).toEqual([true]);
    expect(events.error).toHaveBeenCalledWith("Δεν ήταν δυνατή η ηχογράφηση.");
    expect(events.state).not.toHaveBeenCalledWith("recording");
  });

  it("hands over the audio when stopped", async () => {
    const rec = make();
    const started = rec.start();
    media.allow();
    await started;
    vi.advanceTimersByTime(2000);
    rec.stop();
    await vi.runAllTimersAsync();
    expect(events.audio).toHaveBeenCalledTimes(1);
    expect(media.tracks.map((t) => t.stopped)).toEqual([true]);
    expect(events.state).toHaveBeenLastCalledWith("idle");
  });
});
