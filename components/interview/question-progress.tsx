import { Progress } from "@/components/ui/progress";
import { cn } from "cn";
import { COPY } from "@/lib/copy";

type QuestionProgressProps = {
  questions: { skillTag: string; content: string }[];
  onLocate: (idx: number) => void;
  currentIndex: number;
  questionCount: number;
  followupIdxs: number[];
  frozen: boolean;
  allDone: boolean;
};

export function QuestionProgress({
  questions,
  onLocate,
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
      {questionCount > 0 && (
        <>
          <p className="mt-2 text-xs text-pencil">
            已答 {answered} / {questionCount} 题
          </p>
          <Progress
            value={(answered / questionCount) * 100}
            aria-label={copy.progressTitle}
            className="mt-2"
          />
          <ol className="mt-4 space-y-1">
            {Array.from({ length: questionCount }, (_, i) => {
              const done = i < answered;
              const current = i === currentIndex && !frozen;
              const state = done
                ? copy.questionStateAnswered
                : current
                  ? copy.questionStateCurrent
                  : copy.questionStatePending;
              return (
                <li key={i} aria-current={current ? "step" : undefined}>
                  <button
                    disabled={!done && !current}
                    onClick={() => onLocate(i)}
                    className={cn(
                      "flex w-full min-h-11 text-left items-center gap-2 rounded-md px-2 text-sm",
                      current ? "bg-ink-blue/10 font-semibold text-ink-blue" : "text-pencil",
                    )}
                  >
                    <span className="w-8 font-mono tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                    <span className="truncate">
                      {((done || current) && (questions[i]?.skillTag || questions[i]?.content)) || state}
                    </span>
                    {done && "✓"}
                    {followupIdxs.includes(i) && (
                      <span className="ml-auto text-xs">{copy.followupTag}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </>
  );
}
