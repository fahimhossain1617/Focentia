export type VoiceSessionState =
  | "off"
  | "starting"
  | "listening"
  | "thinking"
  | "replying"
  | "answered";

export interface VoiceSttEngine {
  start(
    stream: MediaStream,
    onText: (fullTextOfSegment: string, isFinal?: boolean) => void
  ): Promise<void> | void;
  stop(): void;
  restart(): void;
}

export interface CreateVoiceSessionOptions<TReply = unknown> {
  stt: VoiceSttEngine;
  ask: (chatId: string, text: string, signal: AbortSignal) => Promise<TReply>;
  newChat: () => Promise<string> | string;
  onState: (state: VoiceSessionState) => void;
  onUserText: (text: string) => void;
  onReply: (chatId: string, reply: TReply, signal: AbortSignal) => Promise<void> | void;
  onLevel: (rms: number) => void;
  onError: (message: string) => void;
}

export interface VoiceSessionController {
  start(): Promise<void>;
  stop(): void;
  readonly chatId: string | undefined;
  readonly state: VoiceSessionState;
}

export function createVoiceSession<TReply = unknown>(
  options: CreateVoiceSessionOptions<TReply>
): VoiceSessionController;
