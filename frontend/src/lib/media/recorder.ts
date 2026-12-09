/** Records the microphone for the agent's message box, without React (useRecorder.ts wraps it). */

/** A recording stops by itself here: about what /agent/transcribe takes. */
export const MAX_SECONDS = 120;
// Shorter is a tap, not speech: nothing is sent.
const MIN_MS = 500;
// Plenty for speech, and two minutes stay well under the upload's 3 MB.
const BITS_PER_SECOND = 64_000;

export type RecorderState = "idle" | "recording" | "transcribing";

export type RecorderEvents = {
  /** The finished recording; the state stays "transcribing" until it settles. */
  onAudio: (audio: Blob) => Promise<void>;
  /** Why recording couldn't start, in Greek. */
  onError: (text: string) => void;
  onState: (state: RecorderState) => void;
  onSeconds: (seconds: number) => void;
};

export function canRecord() {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

/**
 * start() asks for the microphone (the browser asks the student once) and records;
 * stop() hands the audio to onAudio; cancel() drops it, also while the microphone is
 * still being asked for. The microphone is closed whenever a recording ends.
 */
export function createRecorder(events: RecorderEvents) {
  // One recording at a time: set before the microphone is asked for, so a second tap
  // while the browser's permission prompt shows starts nothing.
  let busy = false;
  let recorder: MediaRecorder | null = null;
  let cancelled = false;

  function stop() {
    if (recorder?.state === "recording") recorder.stop();
  }

  function cancel() {
    cancelled = true;
    stop();
  }

  async function start() {
    if (busy) return;
    busy = true;
    cancelled = false;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      busy = false;
      const name = err instanceof DOMException ? err.name : "";
      events.onError(
        name === "NotAllowedError"
          ? "Δεν επιτράπηκε η χρήση του μικροφώνου. Επίτρεψέ το από τις ρυθμίσεις του browser."
          : name === "NotFoundError"
            ? "Δεν βρέθηκε μικρόφωνο."
            : "Δεν ήταν δυνατή η ηχογράφηση.",
      );
      return;
    }
    const close = () => stream.getTracks().forEach((t) => t.stop());
    // Cancelled (or the panel left) while the browser asked.
    if (cancelled) {
      close();
      busy = false;
      return;
    }
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { audioBitsPerSecond: BITS_PER_SECOND });
      rec.start();
    } catch {
      close();
      busy = false;
      events.onError("Δεν ήταν δυνατή η ηχογράφηση.");
      return;
    }
    const chunks: Blob[] = [];
    const started = Date.now();
    recorder = rec;
    events.onSeconds(0);
    events.onState("recording");
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      events.onSeconds(elapsed);
      // Its own recorder: never a later one.
      if (elapsed >= MAX_SECONDS && rec.state === "recording") rec.stop();
    }, 250);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = async () => {
      clearInterval(timer);
      close();
      recorder = null;
      try {
        if (cancelled || Date.now() - started < MIN_MS || chunks.length === 0) return;
        // Safari's type is audio/mp4, Chrome's audio/webm, Firefox's audio/ogg.
        const audio = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        events.onState("transcribing");
        await events.onAudio(audio);
      } finally {
        busy = false;
        events.onState("idle");
      }
    };
  }

  return { start, stop, cancel };
}
