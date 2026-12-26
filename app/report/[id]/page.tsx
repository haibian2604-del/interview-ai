import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient, requireUser } from "@/lib/supabase/server";
import { ScoreRadar } from "@/components/report/score-radar";
import { GenerateReportButton } from "@/components/report/generate-report-button";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Review } from "@/components/report/review";
import { deriveChatMessages } from "@/lib/interview/mappers";
import { RoundsSchema } from "@/lib/ai/schemas";
import { averageScore } from "@/lib/orchestrator/state-machine";
import { COPY } from "@/lib/copy";

export const metadata = { title: COPY.report.title };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // 页面在 middleware PROTECTED 名单内，这里再兜一层归属校验
  let user;
  try {
    user = await requireUser();
  } catch {
    redirect("/login");
  }

  const supabase = await createSupabaseServerClient();
  const { data: interview, error: interviewError } = await supabase
    .from("interviews")
    .select("id, position, status, mode, difficulty, question_count, target_questions")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (interviewError) {
    return (
      <main className="mx-auto w-full max-w-3xl px-10 py-14">
        <ErrorAnnotation text={COPY.report.loadFailed} />
      </main>
    );
  }
  if (!interview) notFound();

  const { data: reportRow, error: reportError } = await supabase
    .from("reports")
    .select("overall_score, dimension_scores, summary_md, strengths_md, improvements_md")
    .eq("interview_id", id)
    .maybeSingle();
  if (reportError) {
    return (
      <main className="mx-auto w-full max-w-3xl px-10 py-14">
        <ErrorAnnotation text={COPY.report.loadFailed} />
      </main>
    );
  }

  const copy = COPY.report;

  if (interview.status !== "completed") return <main className="workspace">{copy.notCompleted}</main>;
  const header = (
    <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <Link href="/dashboard" className="text-sm text-pencil">
          ← 返回面试记录
        </Link>
        <h1 className="page-title mt-4 break-all">{interview.position} · 面试报告</h1>
        <p className="mt-2 text-sm text-pencil">
          {interview.mode === "real"
            ? "真实面试 · " +
              (interview.difficulty === "easy"
                ? "简单"
                : interview.difficulty === "hard"
                  ? "困难"
                  : "中等")
            : "专项练习"}{" "}
          · {interview.question_count} 题{" "}
          {interview.mode === "real" &&
            interview.question_count < interview.target_questions &&
            "· 提前结束"}
        </p>
      </div>
      <Link href={`/interview/new?retry=${id}`} className={buttonVariants()}>
        再练一次
      </Link>
    </header>
  );
  if (!reportRow)
    return (
      <main className="workspace">
        {header}
        <GenerateReportButton key={id} interviewId={id} />
      </main>
    );
  const [questions, history] = await Promise.all([
    supabase
      .from("questions")
      .select("id,idx,content,evaluations(scores,strengths,improvements)")
      .eq("interview_id", id)
      .order("idx"),
    supabase
      .from("messages")
      .select("id,question_id,role,content")
      .eq("interview_id", id)
      .order("created_at"),
  ]);
  if (questions.error || history.error)
    return (
      <main className="workspace">
        {header}
        <ErrorAnnotation text={copy.loadFailed} />
      </main>
    );
  const messages = deriveChatMessages(history.data, new Map(questions.data.map((q) => [q.id, q.idx])));
  const rows = questions.data.map((q) => {
    const evaluation = Array.isArray(q.evaluations) ? q.evaluations[0] : q.evaluations;
    return {
      idx: q.idx,
      content: q.content,
      score: evaluation ? averageScore(evaluation.scores) : null,
      scores: evaluation?.scores,
      rounds: RoundsSchema.safeParse(evaluation?.scores?.rounds).data,
      strengths: evaluation?.strengths,
      improvements: evaluation?.improvements,
      messages: messages.filter(
        (m) => m.questionIdx === q.idx && (m.role !== "interviewer" || m.isFollowupQuestion),
      ),
    };
  });
  const [summary, links] = reportRow.summary_md.split("\n\n跨题核对\n", 2);
  const probeCount = messages.filter((m) => m.questionIdx !== null && m.role === "followup").length;
  const first = rows.flatMap((row) => (row.rounds ? [row.rounds.first] : []));
  const replies = rows.flatMap(
    (row) => row.rounds?.followups.filter((s): s is number => s !== null) ?? [],
  );
  const mean = (values: number[]) =>
    Math.round((values.reduce((sum, x) => sum + x, 0) * 100) / values.length);
  return (
    <main className="workspace [overflow-wrap:anywhere]">
      {header}
      <section className="panel grid items-center gap-4 lg:grid-cols-[2fr_3fr]">
        <div>
          <h2 className="text-sm text-pencil">综合评分</h2>
          <p className="my-3 text-pencil">
            <strong className="text-5xl font-semibold tracking-tight text-ink-blue">
              {reportRow.overall_score}
            </strong>{" "}
            / 100
          </p>
          {first.length > 0 && (
            <div className="mb-4 space-y-1 text-sm">
              <p>
                {rows.length} 道主问题 · {probeCount} 次追问
              </p>
              <p>
                首答均分 {mean(first)}（{first.length} 题）
              </p>
              <p>
                {replies.length
                  ? `追问应对均分 ${mean(replies)}（${replies.length} 次）`
                  : "追问应对暂无评分"}
              </p>
              <p className="text-xs leading-5 text-pencil">
                综合分按每题最终表现等权计算。首答和追问单独展示，不重复计分。仅评价本次回答，未经独立核实的经历和成果属于个人陈述。
              </p>
            </div>
          )}
          <p className="whitespace-pre-wrap text-sm leading-7">{summary}</p>
        </div>
        <ScoreRadar dimensionScores={reportRow.dimension_scores} />
      </section>
      <Review
        links={links}
        rows={rows}
        strengths={reportRow.strengths_md}
        improvements={reportRow.improvements_md}
      />
    </main>
  );
}
