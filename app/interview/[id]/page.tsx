import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient, requireUser } from "@/lib/supabase/server";
import { ChatStream } from "@/components/interview/chat-stream";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
import { deriveChatMessages, type StampData } from "@/lib/interview/mappers";
import { assessment, usesStar } from "@/lib/orchestrator/rubric";
import { COPY } from "@/lib/copy";

export default async function InterviewPage({ params }: { params: Promise<{ id: string }> }) {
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
    .select(
      "id, position, status, current_question_index, question_count, mode, difficulty, target_questions",
    )
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (interviewError) {
    return (
      <main className="mx-auto w-full max-w-3xl px-10 py-14">
        <ErrorAnnotation text={COPY.interview.loadFailed} />
      </main>
    );
  }
  if (!interview) notFound();

  const [{ data: questionRows, error: questionsError }, { data: messageRows, error: messagesError }] =
    await Promise.all([
      supabase
        .from("questions")
        .select("id, idx, content, skill_tag, type")
        .eq("interview_id", id)
        .order("idx"),
      supabase
        .from("messages")
        .select("id, role, content, question_id")
        .eq("interview_id", id)
        .order("created_at"),
    ]);

  if (questionsError || messagesError) {
    return (
      <main className="mx-auto w-full max-w-3xl px-10 py-14">
        <ErrorAnnotation text={COPY.interview.loadFailed} />
      </main>
    );
  }

  const questionIdxById = new Map<string, number>((questionRows ?? []).map((q) => [q.id, q.idx]));
  const questions = (questionRows ?? []).map((q) => ({
    id: q.id,
    content: q.content,
    skillTag: q.skill_tag,
  }));
  const initialMessages = deriveChatMessages(messageRows ?? [], questionIdxById);
  const lastMessage = initialMessages.at(-1);
  const previousMessage = initialMessages.at(-2);
  // 刷新时，尚未作答的追问没有后续回答可供识别；转场则已推进题号。
  if (
    interview.status === "in_progress" &&
    lastMessage?.role === "interviewer" &&
    lastMessage.questionIdx === interview.current_question_index &&
    (previousMessage?.role === "candidate" || previousMessage?.role === "followup") &&
    previousMessage.questionIdx === lastMessage.questionIdx
  ) {
    lastMessage.isFollowupQuestion = true;
  }

  // 已落盘的批改分（卷面还原：刷新后分数章原样归来）
  const questionIds = (questionRows ?? []).map((q) => q.id);
  const initialStamps: Record<number, StampData> = {};
  if (questionIds.length > 0) {
    const { data: evaluationRows, error: evaluationsError } = await supabase
      .from("evaluations")
      .select("question_id, scores, star_completeness")
      .in("question_id", questionIds);
    if (evaluationsError) {
      return (
        <main className="mx-auto w-full max-w-3xl px-10 py-14">
          <ErrorAnnotation text={COPY.interview.loadFailed} />
        </main>
      );
    }
    for (const e of evaluationRows ?? []) {
      const idx = questionIdxById.get(e.question_id);
      if (idx === undefined) continue;
      const q = questionRows.find((q) => q.id === e.question_id);
      const showStar =
        e.scores.starApplicable ?? (q && usesStar(assessment({ ...q, skillTag: q.skill_tag })));
      initialStamps[idx] = {
        scores: e.scores as StampData["scores"],
        starCompleteness: showStar ? Number(e.star_completeness) : null,
      };
    }
  }

  const initialFollowupIdxs = [
    ...new Set(
      initialMessages
        .filter((m) => m.role === "followup" || m.isFollowupQuestion)
        .map((m) => m.questionIdx)
        .filter((x): x is number => x !== null),
    ),
  ];

  // 出卷未完成（draft/generating）时不开考卷
  if (interview.status === "draft" || interview.status === "generating") {
    return (
      <main className="mx-auto w-full max-w-3xl px-10 py-14">
        <ErrorAnnotation text={COPY.interview.notInProgress} />
      </main>
    );
  }

  return (
    <ChatStream
      interviewId={interview.id}
      position={interview.position}
      initialStatus={interview.status}
      initialCurrentIndex={interview.current_question_index}
      initialMessages={initialMessages}
      questions={questions}
      initialStamps={initialStamps}
      initialFollowupIdxs={initialFollowupIdxs}
      difficulty={interview.difficulty}
      mode={interview.mode === "real" ? "real" : "practice"}
      targetQuestions={interview.target_questions}
    />
  );
}
