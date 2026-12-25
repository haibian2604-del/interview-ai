"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
import { Button } from "@/components/ui/button";
import { COPY } from "@/lib/copy";

export function GenerateReportButton({ interviewId }: { interviewId: string }) {
  const router = useRouter();
  const copy = COPY.report;

  const [error, setError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);
  useEffect(() => {
    if (started.current === attempt) return;
    started.current = attempt;

    async function generate() {
      try {
        const res = await fetch("/api/interview/report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ interviewId }),
        });
        if (!res.ok) {
          if (res.status === 401) {
            setError(copy.unauthorized);
            return;
          }
          if (res.status === 409) {
            // 存在未评估的题目：面试尚未阅卷完成
            setError(copy.notCompleted);
            return;
          }
          const payload = (await res.json().catch(() => null)) as { error?: string } | null;
          setError(payload?.error ?? copy.generateFailed);
          return;
        }

        router.refresh();
      } catch {
        setError(copy.generateFailed);
      }
    }
    void generate();
  }, [interviewId, router, copy, attempt]);

  return (
    <section role="status" className="panel text-center">
      {error ? (
        <>
          <ErrorAnnotation text={error} />
          <Button
            className="mt-4"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          >
            重新生成
          </Button>
        </>
      ) : (
        <>
          <p>正在生成面试报告…</p>
          <div className="mt-6 h-40 animate-pulse rounded-xl bg-sidebar" />
        </>
      )}
    </section>
  );
}
