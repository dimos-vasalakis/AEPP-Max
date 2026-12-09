"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

/** The panel stops a recording by itself here: about what /agent/transcribe takes. */
export const MAX_SECONDS = 120;
// Shorter is a tap, not speech: nothing is sent.
const MIN_MS = 500;

export type RecorderState = "idle" | "recording" | "transcribing";

type Options = {
  /** The finished recording; the recorder shows "transcribing" until it settles. */
  onAudio: (audio: Blob) => Promise<void>;
  /** Why recording couldn't start or produced nothing, in Greek. */
  onError: (text: string) => void;
};

const noSubscribe = () => () => {};
function canRecord() {
  return (
    typeof MediaRecorder !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

/**
 * Records the microphone for the agent's message box: start() asks for the microphone
 * (the browser asks the student once), stop() hands the audio to `onAudio`, cancel()
 * drops it. The microphone is released whenever recording ends, unmount included.
 */
export function useRecorder({ onAudio, onError }: Options) {
  // False on the server and before hydration; missing on http pages and old browsers.
  const supported = useSyncExternalStore(noSubscribe, canRecord, () => false);
  const [state, setState] = useState<RecorderState>("idle");
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const cancelled = useRef(false);
  // The latest callbacks, for a recording that ends renders after it started.
  const callbacks = useRef({ onAudio, onError });
  useLayoutEffect(() => {
    callbacks.current = { onAudio, onError };
  });

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  const cancel = useCallback(() => {
    cancelled.current = true;
    stop();
  }, [stop]);

  const start = useCallback(async () => {
    if (recorder.current) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      callbacks.current.onError(
        name === "NotAllowedError"
          ? "Δεν επιτράπηκε η χρήση του μικροφώνου. Επίτρεψέ το από τις ρυθμίσεις του browser."
          : name === "NotFoundError"
            ? "Δεν βρέθηκε μικρόφωνο."
            : "Δεν ήταν δυνατή η ηχογράφηση.",
      );
      return;
    }
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const started = Date.now();
    cancelled.current = false;
    recorder.current = rec;
    setSeconds(0);
    setState("recording");
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS) stop();
    }, 250);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = async () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      recorder.current = null;
      if (cancelled.current || Date.now() - started < MIN_MS || chunks.length === 0) {
        setState("idle");
        return;
      }
      // Safari's type is audio/mp4, Chrome's audio/webm, Firefox's audio/ogg.
      const audio = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      setState("transcribing");
      try {
        await callbacks.current.onAudio(audio);
      } finally {
        setState("idle");
      }
    };
    rec.start();
  }, [stop]);

  // Leaving the page mid-recording: drop it and free the microphone.
  useEffect(() => cancel, [cancel]);

  return { supported, state, seconds, start, stop, cancel };
}
