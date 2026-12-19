/**
 * Browser-Native Speech-to-Text Controller (`speechToText.ts`).
 *
 * Wraps the standard Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`)
 * with deterministic state transitions, safe Unicode transcript merging, friendly
 * all-ages error messages, and 100% leak-free teardown.
 *
 * Zero external servers, zero API keys, zero Win32 coupling.
 */

import { MAX_CHAT_MESSAGE_LEN, sanitizeChatMessage } from "./chatBubbleEngine.ts";

export type SpeechState = "idle" | "listening" | "unsupported" | "error";

export interface SpeechStatusSnapshot {
  state: SpeechState;
  message: string;
  interimText: string;
  finalText: string;
  supported: boolean;
}

/** Minimal typed subset of the browser Web Speech API for strict TypeScript + unit testing. */
export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/**
 * Pure helper: cleanly merges pre-existing input text (`baseText`) with accumulated
 * `finalText` and live `interimText`, enforcing the 160 Unicode code-point chat cap.
 */
export function mergeSpeechTranscript(
  baseText: string,
  finalText: string,
  interimText: string,
  maxLen = MAX_CHAT_MESSAGE_LEN
): string {
  const parts = [baseText.trim(), finalText.trim(), interimText.trim()].filter(Boolean);
  if (parts.length === 0) return "";
  return sanitizeChatMessage(parts.join(" "), maxLen);
}

/**
 * Pure helper: translates raw Web Speech API error codes into friendly all-ages guidance.
 */
export function formatSpeechError(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Allow microphone access to use voice chat";
    case "no-speech":
      return "Didn't hear anything — tap mic to try again";
    case "audio-capture":
      return "No microphone found on this device";
    case "network":
      return "Voice service offline — check your connection";
    case "aborted":
      return "";
    default:
      return "Voice input paused — tap mic to try again";
  }
}

/** Detects browser Web Speech API support without throwing in SSR/Node environments. */
export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as SpeechRecognitionCtor | undefined;
  return typeof ctor === "function" ? ctor : null;
}

export interface SpeechToTextCallbacks {
  onTranscript: (mergedText: string, isFinalChunk: boolean) => void;
  onStatusChange: (snapshot: SpeechStatusSnapshot) => void;
}

export class SpeechToTextController {
  private readonly ctor: SpeechRecognitionCtor | null;
  private readonly lang: string;
  private readonly callbacks: SpeechToTextCallbacks;
  private recognition: SpeechRecognitionLike | null = null;
  private state: SpeechState;
  private statusMessage = "";
  private baseText = "";
  private finalText = "";
  private interimText = "";
  private disposed = false;

  constructor(
    callbacks: SpeechToTextCallbacks,
    options?: { ctor?: SpeechRecognitionCtor | null; lang?: string }
  ) {
    this.callbacks = callbacks;
    this.ctor = options && "ctor" in options ? (options.ctor ?? null) : getSpeechRecognitionCtor();
    this.lang =
      options?.lang ??
      (typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US");
    this.state = this.ctor ? "idle" : "unsupported";
    this.statusMessage = this.ctor ? "" : "Voice typing is not supported in this browser";
  }

  public isSupported(): boolean {
    return this.ctor !== null;
  }

  public isListening(): boolean {
    return this.state === "listening";
  }

  public getSnapshot(): SpeechStatusSnapshot {
    return {
      state: this.state,
      message: this.statusMessage,
      interimText: this.interimText,
      finalText: this.finalText,
      supported: this.ctor !== null,
    };
  }

  private emitStatus(): void {
    if (this.disposed) return;
    this.callbacks.onStatusChange(this.getSnapshot());
  }

  public start(existingInputText = ""): boolean {
    if (this.disposed) return false;
    if (!this.ctor) {
      this.state = "unsupported";
      this.statusMessage = "Voice typing is not supported in this browser";
      this.emitStatus();
      return false;
    }
    if (this.state === "listening") return true;

    this.baseText = existingInputText.trim();
    this.finalText = "";
    this.interimText = "";

    const rec = new this.ctor();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (this.disposed || this.recognition !== rec) return;
      this.state = "listening";
      this.statusMessage = "Listening... speak now";
      this.emitStatus();
    };

    rec.onresult = (event) => {
      if (this.disposed || this.recognition !== rec) return;
      let nextFinal = this.finalText;
      let nextInterim = "";
      let gotFinalChunk = false;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res?.[0]?.transcript ?? "";
        if (!transcript) continue;
        if (res.isFinal) {
          nextFinal = nextFinal ? `${nextFinal} ${transcript.trim()}` : transcript.trim();
          gotFinalChunk = true;
        } else {
          nextInterim = nextInterim ? `${nextInterim} ${transcript.trim()}` : transcript.trim();
        }
      }

      this.finalText = nextFinal;
      this.interimText = nextInterim;
      const merged = mergeSpeechTranscript(this.baseText, this.finalText, this.interimText);
      this.callbacks.onTranscript(merged, gotFinalChunk);
      this.emitStatus();
    };

    rec.onerror = (event) => {
      if (this.disposed || this.recognition !== rec) return;
      const friendly = formatSpeechError(event.error);
      if (event.error === "aborted") {
        this.state = "idle";
        this.statusMessage = "";
      } else {
        this.state = "error";
        this.statusMessage = friendly;
      }
      this.emitStatus();
    };

    rec.onend = () => {
      if (this.recognition === rec) {
        this.detachRecognition(rec);
        this.recognition = null;
      }
      if (this.disposed) return;
      this.interimText = "";
      if (this.state === "listening") {
        this.state = "idle";
        this.statusMessage = "";
      }
      this.emitStatus();
    };

    this.recognition = rec;
    try {
      rec.start();
      // Optimistically mark listening until onstart/onerror settles so rapid double-clicks don't race
      this.state = "listening";
      this.statusMessage = "Listening... speak now";
      this.emitStatus();
      return true;
    } catch {
      this.detachRecognition(rec);
      this.recognition = null;
      this.state = "error";
      this.statusMessage = "Could not start microphone — tap mic to retry";
      this.emitStatus();
      return false;
    }
  }

  public stop(): void {
    const rec = this.recognition;
    if (!rec) {
      if (this.state === "listening") {
        this.state = "idle";
        this.statusMessage = "";
        this.emitStatus();
      }
      return;
    }
    try {
      rec.stop();
    } catch {
      this.detachRecognition(rec);
      this.recognition = null;
      this.state = "idle";
      this.statusMessage = "";
      this.emitStatus();
    }
  }

  public toggle(existingInputText = ""): boolean {
    if (this.state === "listening") {
      this.stop();
      return false;
    }
    return this.start(existingInputText);
  }

  private detachRecognition(rec: SpeechRecognitionLike): void {
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.recognition) {
      const rec = this.recognition;
      this.recognition = null;
      this.detachRecognition(rec);
      try {
        rec.abort();
      } catch {
        // Ignore already-stopped errors during teardown
      }
    }
  }
}
