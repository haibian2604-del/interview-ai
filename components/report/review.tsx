"use client";
import { useState } from "react";
import type { ChatMessage, StampData } from "@/lib/interview/mappers";
import { DIMENSIONS, FOLLOWUP_THRESHOLD } from "@/lib/orchestrator/rubric";
import { COPY } from "@/lib/copy";
type Row = {
  idx: number;
  content: string;
  score: number | null;
  scores?: StampData["scores"];
  strengths?: string;
  improvements?: string;
  messages: ChatMessage[];
};

function Notes({ strengths, improvements }: { strengths?: string; improvements?: string }) {
  return (
    <div className="space-y-6 whitespace-pre-wrap leading-7">
      <section>
        <h3 className="mb-2 font-semibold">表现亮点</h3>
        {strengths || "暂无反馈"}
      </section>
      <section>
        <h3 className="mb-2 font-semibold">改进建议</h3>
        {improvements || "暂无反馈"}
      </section>
    </div>
  );
}

export function Review({
  rows,
  strengths,
  improvements,
}: {
  rows: Row[];
  strengths: string;
  improvements: string;
}) {
  const [detail, setDetail] = useState(false);
  const [filter, setFilter] = useState("全部题目");
  const visible = rows.filter((row) =>
    filter === "有追问"
      ? row.messages.some((m) => m.role === "followup" || m.isFollowupQuestion)
      : filter === "薄弱题目"
        ? row.score !== null && row.score < FOLLOWUP_THRESHOLD
        : true,
  );
  return (
    <>
      <div className="my-6 flex gap-2">
        <button className="choice" aria-pressed={!detail} onClick={() => setDetail(false)}>
          综合分析
        </button>
        <button className="choice" aria-pressed={detail} onClick={() => setDetail(true)}>
          逐题复盘
        </button>
      </div>
      {!detail ? (
        <div className="panel">
          <Notes strengths={strengths} improvements={improvements} />
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap">
            {["全部题目", "有追问", "薄弱题目"].map((f) => (
              <button
                key={f}
                className="choice"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
          {!visible.length && <p className="py-8 text-center text-pencil">没有符合条件的题目</p>}
          {visible.map((row) => (
            <details className="panel mb-3 text-sm" key={row.idx}>
              <summary className="font-medium leading-6">
                <span className="float-right ml-3 text-ink-blue">
                  {row.score === null ? "暂无评分" : Math.round(row.score * 100) + " 分"}
                </span>
                第 {row.idx + 1} 题　{row.content}
              </summary>
              {row.messages.map((m) => (
                <div className="my-5" key={m.id}>
                  <h3 className="mb-2 text-pencil">
                    {m.role === "candidate"
                      ? "你的回答"
                      : m.role === "followup"
                        ? "你的补充回答"
                        : "面试官追问"}
                  </h3>
                  <p className="whitespace-pre-wrap leading-6">{m.content}</p>
                </div>
              ))}
              <div className="my-5 flex flex-wrap gap-3 border-y py-4">
                {row.scores &&
                  DIMENSIONS.map((k) => (
                    <span key={k}>
                      {COPY.interview.dimensions[k]} {Math.round(row.scores![k] * 100)}
                    </span>
                  ))}
              </div>
              <Notes strengths={row.strengths} improvements={row.improvements} />
            </details>
          ))}
        </>
      )}
    </>
  );
}
