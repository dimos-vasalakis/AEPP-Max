import type { Language } from "@/lib/glossa/types";
import type { Effort } from "@/lib/plan";
import { API_URL, apiHeaders, errorFrom } from "./client";
import { createSseParser } from "./sse";

export type AgentMode = "ask" | "agent";

export type ChatRequest = {
  conversation_id: string | null;
  program_id?: string | null;
  /** May be empty when there are images. */
  message: string;
  /** Photos sent with the message: JPEG data URLs (lib/media/image.ts). */
  images?: string[];
  code: string;
  /** Which the editor holds: a ΓΛΩΣΣΑ program or a ψευδογλώσσα algorithm. */
  language?: Language;
  mode: AgentMode;
  /** Agent mode: write_code proposes, and the student approves (Ctrl+Enter). */
  approve?: boolean;
  /** The student's /effort; null for the server's default. */
  effort?: Effort | null;
};

/** GET /agent/usage: today's use against the daily limit (backend schemas/agent.py). */
export type AgentUsage = {
  tokens: number;
  messages: number;
  /** Tokens a day; 0 means no limit. */
  limit: number;
  /** The next midnight, Athens time (ISO). */
  resets_at: string;
};

/** The SSE events of POST /agent/chat (backend/app/agent/stream.py). */
export type AgentEvent =
  | { type: "conversation"; id: string }
  | { type: "text"; delta: string }
  | { type: "tool"; name: string }
  | { type: "edit"; code: string; summary: string }
  | { type: "error"; message: string }
  | { type: "done" };

export async function* streamChat(
  request: ChatRequest,
  signal?: AbortSignal,
): AsyncGenerator<AgentEvent> {
  const res = await fetch(`${API_URL}/api/v1/agent/chat`, {
    method: "POST",
    headers: await apiHeaders(),
    body: JSON.stringify(request),
    signal,
  });
  if (!res.ok || !res.body) throw await errorFrom(res);

  const parse = createSseParser();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    for (const message of parse(value)) {
      yield { type: message.event, ...JSON.parse(message.data) } as AgentEvent;
    }
  }
}

/** POST /agent/transcribe: a voice recording's text, for the message box. */
export async function transcribe(audio: Blob, signal?: AbortSignal): Promise<string> {
  const headers = await apiHeaders();
  headers.delete("Content-Type"); // the browser sets multipart's, with its boundary
  const body = new FormData();
  body.append("audio", audio, "speech");
  const res = await fetch(`${API_URL}/api/v1/agent/transcribe`, {
    method: "POST",
    headers,
    body,
    signal,
  });
  if (!res.ok) throw await errorFrom(res);
  return ((await res.json()) as { text: string }).text;
}
