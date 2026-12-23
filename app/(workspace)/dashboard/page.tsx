import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient, requireUser } from "@/lib/supabase/server";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
import { buttonVariants } from "@/components/ui/button";
import { interviewRecordHref } from "@/lib/interview/record-link";
import { DeleteInterviewButton } from "@/components/dashboard/delete-interview-button";
import { COPY } from "@/lib/copy";

type InterviewRow = {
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

// 题型标签沿用「考前登记表」的文案：目录与登记表是同一册书
const TYPE_LABELS: Record<string, string> = {
  skill: COPY.interviewNew.typeSkill,
  project: COPY.interviewNew.typeProject,
  behavioral: COPY.interviewNew.typeBehavioral,
  mixed: COPY.interviewNew.typeMixed,
};

// 状态章油墨纪律：进行中=蓝墨、已完成=黑墨、待开始=黑墨细框、出卷中/出卷失败/缺考=灰章。
// 灰章用 ink-stamp（D3）：pencil 在章文字处对比度不足 4.5:1，加深一档
const GREY_STAMP = "border-ink-stamp/60 text-ink-stamp";
const STATUS_STAMPS: Record<string, { label: string; className: string }> = {
  ready: { label: COPY.dashboard.statusReady, className: "border-ink/40 text-ink/70" },
  in_progress: {
    label: COPY.dashboard.statusInProgress,
    className: "border-ink-blue bg-ink-blue/[0.06] text-ink-blue",
  },
  completed: {
    label: COPY.dashboard.statusCompleted,
    className: "border-ink bg-ink/[0.05] text-ink",
  },
  generating: { label: COPY.dashboard.statusGenerating, className: GREY_STAMP },
  draft: { label: COPY.dashboard.statusDraft, className: GREY_STAMP },
  abandoned: { label: COPY.dashboard.statusAbandoned, className: GREY_STAMP },
};

function statusStamp(status: string) {
  return STATUS_STAMPS[status] ?? { label: status, className: GREY_STAMP };
}

function reportScore(row: InterviewRow): number | null {
  const r = row.reports;
  if (!r) return null;
  const first = Array.isArray(r) ? r[0] : r;
  return first && first.overall_score != null ? Number(first.overall_score) : null;
}

// 日期：等宽表格数字，印刷品节奏
function formatDate(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 目录编号：新卷在前，最早开卷的是 No.001
function entryNo(total: number, indexDesc: number) {
  return `No.${String(total - indexDesc).padStart(3, "0")}`;
}

// 目录行的六栏栅格：编号 / 岗位 / 题型 / 日期 / 状态章 / 总分章。
// D1：移动端（<lg）目录行降为纵向堆叠卡（编号+岗位 / 元数据 / 章 三行），lg 起保持六栏栅格；
// 分组容器用 lg:contents 在桌面端摊平，单元格照常入栏。
const ROW_GRID =
  "lg:grid lg:grid-cols-[4.5rem_minmax(0,1fr)_4.5rem_6.5rem_8rem_5rem] lg:items-center lg:gap-x-4";

export const metadata = { title: "面试记录 · 面镜 Mirror" };

export default async function DashboardPage() {
  // 页面在 middleware PROTECTED 名单内，这里再兜一层归属校验
  let user;
  try {
    user = await requireUser();
  } catch {
    redirect("/login");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("interviews")
    .select(
      "id, position, interview_type, status, mode, question_count, target_questions, created_at, completed_at, reports(overall_score)",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const interviews = (data ?? []) as InterviewRow[];
  const copy = COPY.dashboard;

  return (
    <main className="min-h-screen bg-paper text-ink">
      <div className="mx-auto w-full max-w-6xl px-5 pb-16 pt-10 sm:px-10">
        {error ? (
          /* 查库失败：错误态渲染，不 crash */
          <ErrorAnnotation text={copy.loadFailed} />
        ) : interviews.length === 0 ? (
          /* 空态：评分簿还是空白册，一支笔引导开卷 */
          <div className="border border-dashed border-ink/20 px-6 py-16 text-center">
            <svg
              aria-hidden
              viewBox="0 0 32 32"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              className="mx-auto h-9 w-9 text-pencil"
            >
              <g transform="rotate(45 16 16)">
                <rect x="13.2" y="3.5" width="5.6" height="16" />
                <path d="M13.2 19.5 16 27l2.8-7.5z" />
                <path d="M16 19.5v4.5" />
              </g>
            </svg>
            <h1 className="mt-5 font-heading text-2xl font-semibold tracking-wide">
              {copy.emptyTitle}
            </h1>
            <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-pencil">{copy.emptyHint}</p>
            <div className="mt-7 flex justify-center">
              <Link
                href="/interview/new"
                className={buttonVariants({ className: "h-10 rounded-none px-6 text-base" })}
              >
                {copy.emptyButton}
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* 目录页头 */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-2 border-ink pb-3">
              <h1 className="font-heading text-2xl font-semibold tracking-wide">
                面试记录
              </h1>
              <p className="font-mono text-xs text-pencil">{copy.headerHint}</p>
            </div>

            {/* 目录表：hairline 行线承担结构，整行可点的条目 hover 走纸感。
                D1：移动端堆叠卡（表头栏目隐藏），lg 起六栏栅格 */}
            <div>
              {/* 表头栏目（移动端隐藏：堆叠卡自带字段语义） */}
              <div
                className={`${ROW_GRID} hidden border-b border-ink/15 pb-2 pr-14 pt-6 font-mono text-[10px] tracking-[0.3em] text-pencil uppercase`}
              >
                  <span>{copy.colNo}</span>
                  <span>{copy.colPosition}</span>
                  <span>{copy.colType}</span>
                  <span>{copy.colDate}</span>
                  <span>{copy.colStatus}</span>
                  <span className="text-right">{copy.colScore}</span>
                </div>
                <ul>
                  {interviews.map((row, i) => {
                    const no = entryNo(interviews.length, i);
                    const href = interviewRecordHref(row.status, row.id);
                    const stamp = statusStamp(row.status);
                    const score = reportScore(row);
                    // 印章逐行缓入落章：目录翻开时的印刷节奏
                    const delay = { animationDelay: `${(i * 0.05).toFixed(2)}s` };
                    // 三段分组：移动端各成一行（编号+岗位 / 元数据 / 章），lg 起 contents 摊平入栅格
                    const cells = (
                      <>
                        <div className="flex min-w-0 items-baseline gap-3 lg:contents">
                          <span className="shrink-0 font-mono text-sm tracking-widest">{no}</span>
                          <span className="min-w-0 truncate font-heading text-lg font-semibold tracking-wide group-hover:underline group-hover:decoration-ink/30 group-hover:underline-offset-4">
                            {row.position}
                          </span>
                        </div>
                        <div className="flex items-center gap-4 lg:contents">
                          <span className="font-mono text-xs text-pencil">
                            {TYPE_LABELS[row.interview_type] ?? row.interview_type}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-pencil">
                            {formatDate(row.created_at)}
                          </span>
                        </div>
                        <div className="flex items-center gap-4 lg:contents">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`mirror-stamp-in inline-block border px-2.5 py-1 font-mono text-xs tracking-[0.25em] ${stamp.className}`}
                              style={delay}
                            >
                              {stamp.label}
                            </span>
                            {/* 模式章：real=红墨描边（评估语义），practice=灰章；提前结束章一律灰 */}
                            <span
                              className={`mirror-stamp-in inline-block border px-2.5 py-1 font-mono text-xs tracking-[0.25em] ${
                                row.mode === "real"
                                  ? "border-ink-red/60 text-ink-red"
                                  : "border-ink/30 text-ink/60"
                              }`}
                              style={delay}
                            >
                              {row.mode === "real" ? copy.modeReal : copy.modePractice}
                            </span>
                            {row.mode === "real" &&
                              row.status === "completed" &&
                              row.question_count < row.target_questions && (
                                <span
                                  className="mirror-stamp-in inline-block border border-ink/30 px-2.5 py-1 font-mono text-xs tracking-[0.25em] text-ink/60"
                                  style={delay}
                                >
                                  {copy.earlyEndTemplate.replace(
                                    "{n}",
                                    String(row.question_count),
                                  )}
                                </span>
                              )}
                          </span>
                          <span className="ml-auto text-right lg:ml-0">
                            {score != null ? (
                              <span
                                className="mirror-stamp-in inline-block border border-ink-red/70 px-2 py-0.5 font-mono text-base leading-6 tabular-nums text-ink-red"
                                style={delay}
                              >
                                {Math.round(score)}
                              </span>
                            ) : (
                              <span className="font-mono text-sm text-pencil">—</span>
                            )}
                          </span>
                        </div>
                      </>
                    );
                    return (
                      <li key={row.id} className="relative list-none">
                        {href ? (
                          <Link
                            href={href}
                            className={`${ROW_GRID} group flex flex-col gap-2.5 border-b border-ink/15 py-4 pr-14 transition-colors hover:bg-ink/[0.03] focus-visible:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-ink`}
                          >
                            {cells}
                          </Link>
                        ) : (
                          <div className={`${ROW_GRID} flex flex-col gap-2.5 border-b border-ink/15 py-4 pr-14`}>{cells}</div>
                        )}
                        <div className="absolute right-0 top-1/2 -translate-y-1/2">
                          <DeleteInterviewButton interviewId={row.id} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
