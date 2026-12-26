"use client";
import { useState } from "react";
import type { Rounds } from "@/lib/ai/schemas";
import type { ChatMessage, StampData } from "@/lib/interview/mappers";
import { DIMENSIONS, FOLLOWUP_THRESHOLD } from "@/lib/orchestrator/rubric";
import { COPY } from "@/lib/copy";
type Row = {
  idx: number;
  content: string;
  score: number | null;
  rounds?: Rounds;
  scores?: StampData["scores"];
  strengths?: string;
  improvements?: string;
  messages: ChatMessage[];
};

function Notes({
  strengths,
  improvements,
  links,
  rows,
}: {
  strengths?: string;
  improvements?: string;
  rows?: Row[];
  links?: string;
}) {
  function renderNotes(text?: string) {
    if (!text) return "暂无反馈";
    if (!rows) return text;
    return text.split("\n\n").map((block, i) => {
      const refs = [
        ...block.matchAll(/^(?:补充证据 · |待澄清证据 · )?第 (\d+) 题 · (首答|追问 (\d+))「/gm),
      ];
      return (
        <div className="mb-4" key={i}>
          <p>{block}</p>
          {refs.map((match, index) => {
            const row = rows[Number(match[1]) - 1];
            const answer = row?.messages.filter((m) => m.role !== "interviewer")[Number(match[3] ?? 0)];
            if (!answer) return null;
            const previous = row.messages[row.messages.indexOf(answer) - 1];
            return (
              <details key={index} className="mt-1 text-sm">
                <summary className="cursor-pointer text-ink-blue">
                  查看第 {match[1]} 题{match[2]}原文
                </summary>
                <p className="mt-2 text-pencil">
                  {previous?.role === "interviewer" ? previous.content : row.content}
                </p>
                <p>{answer.content}</p>
              </details>
            );
          })}
        </div>
      );
    });
  }
  return (
    <div className="space-y-6 whitespace-pre-wrap leading-7">
      {links && (
        <section>
          <h3 className="mb-2 font-semibold">跨题核对</h3>
          {renderNotes(links)}
        </section>
      )}
      <section>
        <h3 className="mb-2 font-semibold">表现亮点</h3>
        {renderNotes(strengths)}
      </section>
      <section>
        <h3 className="mb-2 font-semibold">改进建议</h3>
        {renderNotes(improvements)}
      </section>
    </div>
  );
}

export function Review({
  rows,
  strengths,
  improvements,
  links,
}: {
  rows: Row[];
  links?: string;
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
          <Notes links={links} rows={rows} strengths={strengths} improvements={improvements} />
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
              {row.rounds && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-pencil">
                  <span>首答 {Math.round(row.rounds.first * 100)} 分</span>
                  {row.rounds.followups.length === 0 && <span>未追问</span>}
                  {row.rounds.followups.map((score, i) => (
                    <span key={i}>
                      追问 {i + 1} 应对 {score === null ? "未评分" : Math.round(score * 100) + " 分"}
                    </span>
                  ))}
                  {row.score !== null && <span>最终掌握 {Math.round(row.score * 100)} 分</span>}
                </div>
              )}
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
