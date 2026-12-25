"use client";
import Link from "next/link";
import { useState } from "react";
import { interviewRecordHref, statusLabels } from "@/lib/interview/record-link";
import { DeleteInterviewButton } from "@/components/dashboard/delete-interview-button";
import { COPY } from "@/lib/copy";
import { Search } from "lucide-react";
export type InterviewRow = {
  current_question_index: number;
  id: string;
  position: string;
  interview_type: string;
  status: string;
  mode: string;
  target_questions: number;
  question_count: number;
  created_at: string;
  completed_at: string | null;
  // reports 按 interview_id unique：PostgREST 可能给对象或单元素数组，两种形状都兼容
  reports: { overall_score: number } | { overall_score: number }[] | null;
};

const TYPE_LABELS: Record<string, string> = {
  skill: COPY.interviewNew.typeSkill,
  project: COPY.interviewNew.typeProject,
  behavioral: COPY.interviewNew.typeBehavioral,
  mixed: COPY.interviewNew.typeMixed,
};

function reportScore(row: InterviewRow): number | null {
  const r = row.reports;
  if (!r) return null;
  const first = Array.isArray(r) ? r[0] : r;
  return first && first.overall_score != null ? Number(first.overall_score) : null;
}

const date = (d: Date) => d.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
export function Records({ rows }: { rows: InterviewRow[] }) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("");
  const [status, setStatus] = useState("");
  const groups = new Map<string, InterviewRow[]>();
  const now = new Date();
  for (const row of rows) {
    if (
      (mode && row.mode !== mode) ||
      (status && row.status !== status) ||
      !row.position.toLowerCase().includes(query.trim().toLowerCase())
    )
      continue;
    const day = date(new Date(row.created_at));
    const title =
      day === date(now) ? "今天" : day === date(new Date(now.getTime() - 86400000)) ? "昨天" : day;
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title)!.push(row);
  }
  return (
    <>
      <div className="flex gap-3">
        <label className="field flex items-center gap-2">
          <Search size={18} className="text-pencil" />
          <input
            className="min-w-0 flex-1"
            placeholder="搜索面试岗位"
            aria-label="搜索面试岗位"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          className="field w-auto shrink-0"
          aria-label="面试模式"
          value={mode}
          onChange={(e) => setMode(e.target.value)}
        >
          <option value="">全部模式</option>
          <option value="practice">专项练习</option>
          <option value="real">真实面试</option>
        </select>
      </div>
      <div className="mt-4 flex flex-wrap">
        {["", "in_progress", "completed", "abandoned", "ready", "generating", "draft"].map(
          (key) =>
            (!key || key === status || rows.some((r) => r.status === key)) && (
              <button
                key={key}
                className="choice"
                aria-pressed={status === key}
                onClick={() => setStatus(key)}
              >
                {statusLabels[key] || "全部"}
              </button>
            ),
        )}
      </div>
      {!groups.size && (
        <p className="py-20 text-center text-pencil">
          {rows.length ? "没有匹配的面试记录" : "还没有面试记录，开始第一场面试吧。"}
        </p>
      )}
      {[...groups].map(([day, items]) => (
        <section key={day}>
          <h2 className="mt-8 mb-3 text-sm font-medium text-pencil">{day}</h2>
          <ul className="panel divide-y p-0 sm:p-0">
            {items.map((row) => {
              const href = interviewRecordHref(row.status, row.id);
              const score = reportScore(row);
              const real = row.mode === "real";
              return (
                <li key={row.id} className="flex items-center gap-2 px-3 py-4 sm:gap-5 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-medium">{row.position}</h3>
                    <p className="mt-1 text-xs text-pencil">
                      {real ? "真实面试" : "专项练习 · " + TYPE_LABELS[row.interview_type]} ·{" "}
                      {statusLabels[row.status]}{" "}
                      {row.status === "in_progress" &&
                        row.current_question_index +
                          "/" +
                          (real ? row.target_questions : row.question_count)}
                      {real &&
                        row.status === "completed" &&
                        row.question_count < row.target_questions &&
                        " · 提前结束"}
                    </p>
                  </div>
                  {score !== null && <strong className="text-sm">{score} 分</strong>}
                  {href && (
                    <Link className="text-sm text-ink-blue" href={href}>
                      {row.status === "completed"
                        ? "查看报告"
                        : row.status === "ready"
                          ? "开始面试"
                          : "继续面试"}
                    </Link>
                  )}
                  <DeleteInterviewButton interviewId={row.id} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
