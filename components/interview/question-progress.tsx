import { Progress } from "@/components/ui/progress";
import { cn } from "cn";
import { COPY } from "@/lib/copy";

type QuestionProgressProps = {
  currentIndex: number;
  questionCount: number;
  followupIdxs: number[];
  frozen: boolean;
  allDone: boolean;
};

export function QuestionProgress({
  currentIndex,
  questionCount,
  followupIdxs,
  frozen,
  allDone,
}: QuestionProgressProps) {
  const copy = COPY.interview;
  const answered = allDone ? questionCount : Math.min(currentIndex, questionCount);

  return (
    <>
      <h2 className="font-heading font-semibold">{copy.progressTitle}</h2>
      {questionCount > 0 && (
        <>
          <p className="mt-2 text-xs text-slate-600">已答 {answered} / {questionCount} 题</p>
          <Progress value={(answered / questionCount) * 100} aria-label={copy.progressTitle} className="mt-2" />
          <ol className="mt-4 space-y-1">
            {Array.from({ length: questionCount }, (_, i) => {
              const done = i < answered;
              const current = i === currentIndex && !frozen;
              const state = done
                ? copy.questionStateAnswered
                : current ? copy.questionStateCurrent : copy.questionStatePending;
              return (
                <li
                  key={i}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "flex min-h-9 items-center gap-2 rounded-md px-2 text-sm",
                    current ? "bg-blue-100 font-semibold text-ink-blue" : "text-slate-600",
                  )}
                >
                  <span className="w-8 font-mono tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  <span>{state}</span>
                  {followupIdxs.includes(i) && <span className="ml-auto text-xs">{copy.followupTag}</span>}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </>
  );
}
