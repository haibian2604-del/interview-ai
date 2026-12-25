import { COPY } from "@/lib/copy";

export const statusLabels: Record<string, string> = {
  ready: COPY.dashboard.statusReady,
  in_progress: COPY.dashboard.statusInProgress,
  completed: COPY.dashboard.statusCompleted,
  generating: COPY.dashboard.statusGenerating,
  draft: COPY.dashboard.statusDraft,
  abandoned: COPY.dashboard.statusAbandoned,
};

// 点击行为：未阅卷的卷（待开始/进行中）回面试现场续答；阅卷完成的看批注；其余章封存不可点
export function interviewRecordHref(status: string, id: string): string | null {
  if (status === "ready" || status === "in_progress") return `/interview/${id}`;
  if (status === "completed") return `/report/${id}`;
  return null;
}
