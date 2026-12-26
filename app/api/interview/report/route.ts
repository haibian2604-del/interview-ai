import { NextResponse } from "next/server";
import { createSupabaseServerClient, requireUser } from "@/lib/supabase/server";
import { assessment, usesStar } from "@/lib/orchestrator/rubric";
import { questionStage } from "@/lib/orchestrator/real-mode";
import { generateReport } from "@/lib/agents/report-writer";
import { deriveChatMessages } from "@/lib/interview/mappers";
import { EvaluationSchema, RoundsSchema, type Rounds, type Evaluation } from "@/lib/ai/schemas";
import { COPY } from "@/lib/copy";
import { serverErrorResponse } from "@/lib/api/server-error";

export const maxDuration = 120;

export async function POST(request: Request) {
  // /api/* 不在 middleware 的 PROTECTED 名单内，这里自己兜住未登录（与 /api/resume/parse 同一先例）
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: COPY.api.unauthorized }, { status: 401 });
  }
  // 与 answer/start 同先例：非法 body 400（此前这里无兜底，坏 JSON 会变成未处理 500）
  let interviewId: string;
  try {
    ({ interviewId } = (await request.json()) as { interviewId: string });
  } catch {
    return NextResponse.json({ error: COPY.api.invalidJson }, { status: 400 });
  }
  const supabase = await createSupabaseServerClient();

  const { data: interview } = await supabase
    .from("interviews")
    .select("id, position, status, mode, target_questions")
    .eq("id", interviewId)
    .eq("user_id", user.id)
    .single();
  if (!interview) return NextResponse.json({ error: COPY.api.interviewNotFound }, { status: 404 });

  if (interview.status !== "completed")
    return NextResponse.json({ error: COPY.report.notCompleted }, { status: 409 });
  // 幂等：已有报告直接返回
  const { data: existing } = await supabase
    .from("reports")
    .select("id")
    .eq("interview_id", interviewId)
    .maybeSingle();
  if (existing) return NextResponse.json({ reportId: existing.id });

  // 先查题目（带 id），再按 question_id 查评估，按 idx 对齐
  const { data: questions } = await supabase
    .from("questions")
    .select("id, idx, content, type, skill_tag")
    .eq("interview_id", interviewId)
    .order("idx");
  // 零题（draft/generating 面试）不进报告生成：PostgREST 空 in() 列表会 400，
  // 且没有题目的面试永远谈不上「阅卷完成」，语义同未完成 → 409
  if (!questions || questions.length === 0) {
    return NextResponse.json({ error: COPY.api.unevaluatedQuestions }, { status: 409 });
  }
  const kinds = questions.map((q) =>
    assessment(
      { ...q, skillTag: q.skill_tag },
      interview.mode === "real" ? questionStage(q.idx, interview.target_questions) : undefined,
    ),
  );
  const qIds = questions.map((q) => q.id);
  const { data: evalRows } = await supabase
    .from("evaluations")
    .select("question_id, scores, star_completeness, strengths, improvements")
    .in("question_id", qIds);

  const byQuestion = new Map((evalRows ?? []).map((e) => [e.question_id, e]));
  const aligned: (Evaluation & { rounds?: Rounds })[] = [];
  for (const q of questions) {
    const e = byQuestion.get(q.id);
    if (!e) return NextResponse.json({ error: COPY.api.unevaluatedQuestions }, { status: 409 });
    const evaluation = EvaluationSchema.safeParse({
      scores: e.scores,
      starCompleteness:
        usesStar(kinds[aligned.length]) && e.scores?.starApplicable !== false
          ? Number(e.star_completeness)
          : null,
      strengths: e.strengths,
      improvements: e.improvements,
    });
    if (!evaluation.success)
      return NextResponse.json({ error: COPY.api.unevaluatedQuestions }, { status: 409 });
    aligned.push({ ...evaluation.data, rounds: RoundsSchema.safeParse(e.scores?.rounds).data });
  }

  const { data: history, error: historyError } = await supabase
    .from("messages")
    .select("id,question_id,role,content")
    .eq("interview_id", interviewId)
    .order("created_at");
  if (historyError) return serverErrorResponse("[interview/report] history", historyError, 500);
  const messages = deriveChatMessages(history, new Map(questions.map((q, i) => [q.id, i])));

  // LLM 失败：原始 message 只进日志，客户端拿通用文案
  let report: Awaited<ReturnType<typeof generateReport>>;
  try {
    report = await generateReport(user.id, {
      position: interview.position,
      questionContents: questions.map((q) => q.content),
      evaluations: aligned,
      kinds,
      messages,
    });
  } catch (e) {
    return serverErrorResponse("[interview/report]", e, 502);
  }

  const { data: inserted, error } = await supabase
    .from("reports")
    .insert({
      interview_id: interviewId,
      overall_score: report.overallScore,
      dimension_scores: report.dimensionScores,
      summary_md: report.summary,
      strengths_md: report.strengths,
      improvements_md: report.improvements,
    })
    .select("id")
    .single();
  if (error) {
    // B5：双开页并发誊写撞 interview_id 唯一约束（23505）时回读已有报告，幂等返回
    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("reports")
        .select("id")
        .eq("interview_id", interviewId)
        .maybeSingle();
      if (existing) return NextResponse.json({ reportId: existing.id });
    }
    return serverErrorResponse("[interview/report] insert report failed:", error.message, 500);
  }
  return NextResponse.json({ reportId: inserted.id });
}
