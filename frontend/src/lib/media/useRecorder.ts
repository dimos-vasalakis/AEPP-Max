"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { canRecord, createRecorder, type RecorderState } from "./recorder";

type Options = {
  /** The finished recording; the state is "transcribing" until it settles. */
  onAudio: (audio: Blob) => Promise<void>;
  /** Why recording couldn't start, in Greek. */
  onError: (text: string) => void;
};

const noSubscribe = () => () => {};

/** The message box's 🎤 (lib/media/recorder.ts), with its state for rendering. The
 *  recording is dropped, and the microphone closed, when the component unmounts. */
export function useRecorder({ onAudio, onError }: Options) {
  // False on the server and before hydration; missing on http pages and old browsers.
  const supported = useSyncExternalStore(noSubscribe, canRecord, () => false);
  const [state, setState] = useState<RecorderState>("idle");
  const [seconds, setSeconds] = useState(0);
  // The latest callbacks, for a recording that ends renders after it started.
  const callbacks = useRef({ onAudio, onError });
  useLayoutEffect(() => {
    callbacks.current = { onAudio, onError };
  });
  const recorder = useRef<ReturnType<typeof createRecorder> | null>(null);
  useEffect(() => {
    const created = createRecorder({
      onAudio: (audio) => callbacks.current.onAudio(audio),
      onError: (text) => callbacks.current.onError(text),
      onState: setState,
      onSeconds: setSeconds,
    });
    recorder.current = created;
    return () => {
      created.cancel();
      recorder.current = null;
    };
  }, []);

  const start = useCallback(async () => recorder.current?.start(), []);
  const stop = useCallback(() => recorder.current?.stop(), []);
  const cancel = useCallback(() => recorder.current?.cancel(), []);
  return { supported, state, seconds, start, stop, cancel };
}
