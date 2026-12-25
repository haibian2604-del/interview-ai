"use client";

import { Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { COPY } from "@/lib/copy";
import { formatElapsed } from "@/lib/voice/recorder-core";
import type { VoiceRecorderState } from "@/lib/voice/use-voice-recorder";

export function VoiceInputButton({
  state,
  meter,
  elapsedSeconds,
  starting = false,
  disabled,
  onToggle,
  onCancel,
}: {
  state: VoiceRecorderState;
  meter: React.RefObject<HTMLMeterElement | null>;
  elapsedSeconds: number;
  /** getUserMedia 授权等待中：按钮转「连接中」禁用态 */
  starting?: boolean;
  disabled: boolean;
  onToggle: () => void;
  onCancel: () => void;
}) {
  const copy = COPY.voice;
  if (state === "transcribing") {
    return (
      <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled>
        {copy.transcribing}
      </Button>
    );
  }
  if (state === "recording") {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed="true"
          className="rounded-lg border-ink-blue text-ink-blue"
          onClick={onToggle}
        >
          {copy.stopAndTranscribe}
        </Button>
        <span className="font-mono text-xs tabular-nums text-ink-blue" aria-live="off">
          {formatElapsed(elapsedSeconds)} <meter aria-label="录音音量" ref={meter} className="w-12" />
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11 min-w-11 rounded-lg text-pencil hover:text-ink md:min-h-0"
          onClick={onCancel}
        >
          {copy.cancelRecording}
        </Button>
      </span>
    );
  }
  if (starting) {
    return (
      <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled>
        {copy.connecting}
      </Button>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="size-10 rounded-full border-transparent"
      aria-label={copy.startRecording}
      disabled={disabled}
      onClick={onToggle}
    >
      <Mic className="size-5" />
    </Button>
  );
}
