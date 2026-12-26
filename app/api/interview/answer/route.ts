import { NextResponse } from "next/server";
import { createSupabaseServerClient, requireUser } from "@/lib/supabase/server";
import { evaluateAnswer } from "@/lib/agents/evaluator";
import { answerCandidate, probeInstructions, streamInterviewer } from "@/lib/agents/interviewer";
import {
  interviewMemory,
  selectProbe,
  recordRounds,
  averageScore,
  decideNextAction,
  type NextAction,
} from "@/lib/orchestrator/state-machine";
import { INVITATION, questionStage, decideRealNextAction } from "@/lib/orchestrator/real-mode";
import { loadCompositeScores } from "@/lib/interview/scores";
import { RoundsSchema, type Turn } from "@/lib/ai/schemas";
import { rowToQuestion, candidateTurnCount, toAgentRole, type AgentRole } from "@/lib/interview/mappers";
import { teeWithPersist } from "@/lib/interview/stream-persist";

import { COPY } from "@/lib/copy";
import { serverErrorResponse } from "@/lib/api/server-error";

export const maxDuration = 300;

export async function POST(request: Request) {
  // /api/* 不在 middleware 的 PROTECTED 名单内，这里自己兜住未登录（与 /api/resume/parse 同一先例）
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: COPY.api.unauthorized }, { status: 401 });
  }

  let body: { interviewId?: string; answer?: string; closing?: boolean };
  try {
    body = (await request.json()) as { interviewId?: string; answer?: string; closing?: boolean };
  } catch {
    return NextResponse.json({ error: COPY.api.invalidJson }, { status: 400 });
  }
  const { interviewId, answer } = body;
  if (!interviewId || typeof answer !== "string" || !answer.trim()) {
    return NextResponse.json({ error: COPY.api.missingInterviewIdOrAnswer }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();

  const { data: interview, error: interviewError } = await supabase
    .from("interviews")
    .select(
      "id, status, current_question_index, question_count, mode, target_questions, position, jd_text, resumes(structured_json)",
    )
    .eq("id", interviewId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (interviewError) {
    return serverErrorResponse("[interview/answer] load interview failed:", interviewError.message, 500);
  }
  if (!interview) {
    return NextResponse.json({ error: COPY.interview.notFound }, { status: 404 });
  }
  if (interview.status !== "in_progress") {
    return NextResponse.json({ error: COPY.interview.notInProgress }, { status: 409 });
  }

  const idx = interview.current_question_index;
  const [{ data: question, error: questionError }, { data: history, error: historyError }] =
    await Promise.all([
      supabase
        .from("questions")
        .select("*")
        .eq("interview_id", interviewId)
        .eq("idx", idx)
        .maybeSingle(),
      supabase
        .from("messages")
        .select("role, content, question_id")
        .eq("interview_id", interviewId)
        .order("created_at"),
    ]);
  if (questionError || historyError) {
    const message = questionError?.message ?? historyError?.message ?? "";
    return serverErrorResponse("[interview/answer] load question/history failed:", message, 500);
  }
  if (!question) {
    return NextResponse.json({ error: COPY.api.questionNotFound }, { status: 404 });
  }

  const last = history?.at(-1);
  const closing =
    interview.mode === "real" &&
    last?.question_id === null &&
    last.role === "interviewer" &&
    last.content === INVITATION;
  if (closing !== (body.closing === true))
    return NextResponse.json({ error: "面试进度已变化，请刷新页面。" }, { status: 409 });
  if (closing) {
    let reply;
    try {
      reply = await answerCandidate(user.id, interview.position, interview.jd_text ?? "", answer);
    } catch (error) {
      return serverErrorResponse("[interview/closing]", error, 502);
    }
    const now = Date.now();
    const { data: completed, error } = await supabase
      .from("interviews")
      .update({ status: "completed", completed_at: new Date(now).toISOString() })
      .eq("id", interviewId)
      .eq("status", "in_progress")
      .select("id")
      .maybeSingle();
    if (error) return serverErrorResponse("[interview/closing]", error, 500);
    if (!completed) return NextResponse.json({ error: COPY.interview.notInProgress }, { status: 409 });
    const { error: saveError } = await supabase.from("messages").insert([
      {
        interview_id: interviewId,
        question_id: null,
        role: "candidate",
        content: answer,
        created_at: new Date(now).toISOString(),
      },
      {
        interview_id: interviewId,
        question_id: null,
        role: "interviewer",
        content: reply,
        created_at: new Date(now + 1).toISOString(),
      },
    ]);
    if (saveError) {
      const { error: rollback } = await supabase
        .from("interviews")
        .update({ status: "in_progress", completed_at: null })
        .eq("id", interviewId)
        .eq("status", "completed");
      return serverErrorResponse("[interview/closing] save", rollback ?? saveError, 500);
    }
    return new Response(reply, { headers: { "X-Interview-Action": "finish" } });
  }

  const memory = interviewMemory(history ?? [], question.id);
  const profile = Array.isArray(interview.resumes) ? interview.resumes[0] : interview.resumes;
  const context = JSON.stringify({
    position: interview.position,
    projects: profile?.structured_json?.projects,
    experiences: profile?.structured_json?.experiences,
    prior: memory.prior,
  });
  const candidateTurns = candidateTurnCount(history ?? [], question.id);
  let previous;
  if (candidateTurns > 0) {
    const { data, error } = await supabase
      .from("evaluations")
      .select("scores")
      .eq("question_id", question.id)
      .maybeSingle();
    if (error) return serverErrorResponse("[interview/answer] read scores", error, 500);
    previous = RoundsSchema.safeParse(data?.scores?.rounds).data;
  }
  const { data: insertedMessage, error: candidateInsertError } = await supabase
    .from("messages")
    .insert({
      interview_id: interviewId,
      question_id: question.id,
      role: candidateTurns > 0 ? "followup" : "candidate",
      content: answer,
    })
    .select("id")
    .single();
  if (candidateInsertError || !insertedMessage) {
    return serverErrorResponse(
      "[interview/answer] insert candidate message failed",
      candidateInsertError ?? new Error("inserted message missing"),
    );
  }

  // C2：追问轮回答（role=followup）也是候选人的原话，喂 Agent 前归一，
  // 否则评估里被标成「面试官：」、面试官对话史里被当成 assistant 自己的话
  const agentHistory: { role: AgentRole; content: string }[] = memory.current.map((m) => ({
    role: toAgentRole(m.role),
    content: m.content,
  }));

  // 评估 Agent（独立人格，只看题目与回答原文）；DB 行先过 camelCase 映射铁律
  const stage = interview.mode === "real" ? questionStage(idx, interview.target_questions) : undefined;
  let evaluation: Turn;
  try {
    evaluation = await evaluateAnswer(user.id, {
      question: rowToQuestion(question),
      stage,
      memory: context,
      transcript: [...agentHistory, { role: "candidate", content: answer }],
    });
  } catch (e) {
    // I1：评估失败回滚刚插入的 candidate 行——重试不重复落盘、transcript 不被污染
    const { error: rollbackError } = await supabase
      .from("messages")
      .delete()
      .eq("id", insertedMessage.id);
    if (rollbackError) {
      console.error("[interview/answer] rollback candidate message failed:", rollbackError.message);
    }
    // B1：评估失败原因（可能含上游网关细节）只进服务端日志，客户端拿通用文案
    return serverErrorResponse("[interview/answer]", e, 502);
  }
  const rounds = recordRounds(previous, candidateTurns, evaluation);
  const { error: upsertError } = await supabase.from("evaluations").upsert(
    {
      question_id: question.id,
      scores: { ...evaluation.scores, rounds, starApplicable: evaluation.starCompleteness !== null },
      // 兼容非空列；读取时由 starApplicable 区分不适用与实际零分。
      star_completeness: evaluation.starCompleteness ?? 0,
      strengths: evaluation.strengths,
      improvements: evaluation.improvements,
    },
    { onConflict: "question_id" },
  );
  if (upsertError) {
    return serverErrorResponse("[interview/answer] upsert evaluation failed:", upsertError.message, 500);
  }

  // 编排器确定性决策（唯一事实来源）。real 模式：追问优先于终止；结束只来自终止规则引擎。
  const probe = selectProbe({
    real: stage ? { stage, index: idx } : undefined,
    question: rowToQuestion(question),
    probe: evaluation.probe,
    answers: [...agentHistory.filter((m) => m.role === "candidate").map((m) => m.content), answer],
    asked: agentHistory.filter((m) => m.role === "interviewer").map((m) => m.content),
    used: memory.used + Number(candidateTurns > 0),
    total: interview.mode === "real" ? interview.target_questions : interview.question_count,
  });
  let next: NextAction;
  let endEarly = false;
  if (interview.mode === "real") {
    let composites;
    try {
      composites = await loadCompositeScores(supabase, interviewId);
    } catch (e) {
      return serverErrorResponse("[interview/answer] load composite scores failed:", e, 500);
    }
    const real = decideRealNextAction({
      probe,
      score: averageScore(evaluation.scores),
      followupCount: candidateTurns,
      composites,
      target: interview.target_questions,
    });
    next = real.action;
    endEarly = real.endEarly;
  } else {
    next = decideNextAction({
      probe,
      score: averageScore(evaluation.scores),
      followupCount: candidateTurns,
      isLastQuestion: idx === interview.question_count - 1,
    });
  }

  const headers = {
    "X-Interview-Action": next.action,
    "X-Interview-Scores": JSON.stringify({
      scores: evaluation.scores,
      starCompleteness: evaluation.starCompleteness,
    }),
    ...(endEarly ? { "X-Interview-End": "early" } : {}),
  };
  if (next.action === "finish" && interview.mode === "real") {
    const { error } = await supabase.from("messages").insert({
      interview_id: interviewId,
      question_id: null,
      role: "interviewer",
      content: INVITATION,
    });
    if (error) return serverErrorResponse("[interview/invite]", error, 500);
    return new Response(INVITATION, { headers: { ...headers, "X-Interview-Action": "invite" } });
  }
  if (next.action === "finish") {
    const { error } = await supabase
      .from("interviews")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("id", interviewId);
    if (error) {
      return serverErrorResponse("[interview/answer] mark completed failed:", error.message, 500);
    }
  } else if (next.action === "next_question") {
    // real 与 practice 同一推进语义：先把 index 指向尚未生成的下一题空位，
    // 恢复链路靠「currentIndex >= 已生成题数」确定性派生待生成状态
    const { error } = await supabase
      .from("interviews")
      .update({ current_question_index: idx + 1 })
      .eq("id", interviewId);
    if (error) {
      return serverErrorResponse("[interview/answer] advance question failed:", error.message, 500);
    }
  }

  // 真实面试由下一题一次完成衔接，避免先点评再单独发问。
  if (interview.mode === "real" && next.action === "next_question") {
    return new Response(null, { status: 204, headers: { ...headers, "X-Interview-Next": "generate" } });
  }
  const followupText = probe ? probeInstructions(interview.mode, rowToQuestion(question), probe) : null;
  const payload: Parameters<typeof streamInterviewer>[2] = {
    question: rowToQuestion(question),
    history: [...agentHistory, { role: "candidate" as const, content: answer }],
    followupText,
    probe: probe ?? undefined,
    reference: probe?.intent === "conflict" ? context : undefined,
  };
  if (next.action === "next_question" && interview.mode !== "real") {
    const { data: nextQuestion, error: nextQuestionError } = await supabase
      .from("questions")
      .select("*")
      .eq("interview_id", interviewId)
      .eq("idx", idx + 1)
      .maybeSingle();
    if (nextQuestionError) {
      return serverErrorResponse(
        "[interview/answer] load next question failed:",
        nextQuestionError.message,
        500,
      );
    }
    payload.nextQuestion = nextQuestion ? rowToQuestion(nextQuestion) : undefined;
  }

  let result: Awaited<ReturnType<typeof streamInterviewer>>;
  try {
    const interviewerMode = next.action === "followup" ? "followup" : "transition";
    result = await streamInterviewer(user.id, interviewerMode, payload);
  } catch (e) {
    return serverErrorResponse("[interview/answer]", e, 502);
  }

  // 旁路累积全文，流结束后落盘面试官消息；同时通过自定义头告知编排结果与批改分
  const textStreamForClient = teeWithPersist(
    result.textStream,
    async (full) => {
      const { error } = await supabase.from("messages").insert({
        interview_id: interviewId,
        question_id: question.id,
        role: "interviewer",
        content: full,
      });
      if (error) throw new Error(error.message);
    },
    "interview/answer",
    COPY.interview.streamInterrupted,
  );

  return new Response(textStreamForClient, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      ...headers,
    },
  });
}
