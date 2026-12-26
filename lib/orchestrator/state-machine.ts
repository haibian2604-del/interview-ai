import type { QuestionStage } from "./real-mode";
import type { Question, Turn, Rounds } from "@/lib/ai/schemas";
import { DIMENSIONS, FOLLOWUP_THRESHOLD, type Dimension } from "./rubric";

export { FOLLOWUP_THRESHOLD };

export type NextAction = { action: "followup" } | { action: "next_question" } | { action: "finish" };

export function averageScore(scores: Record<Dimension, number>): number {
  return DIMENSIONS.reduce((sum, d) => sum + scores[d], 0) / DIMENSIONS.length;
}

type Message = { role: string; content: string; question_id: string | null };

export function interviewMemory(history: Message[], currentId?: string) {
  const current = history.filter((m) => m.question_id === currentId);
  const prior = new Map<string, { topic: string; answers: string[]; probes: string[] }>();
  for (const m of history) {
    if (!m.question_id || m.question_id === currentId) continue;
    const entry = prior.get(m.question_id) ?? { topic: "", answers: [], probes: [] };
    if (m.role !== "interviewer") entry.answers.push(m.content.slice(0, 220));
    else if (!entry.answers.length) entry.topic = m.content.slice(0, 120);
    else entry.probes.push(m.content.slice(0, 120));
    prior.set(m.question_id, entry);
  }
  return {
    current,
    prior: [...prior.values()],
    used: history.filter((m) => m.role === "followup").length,
  };
}

const skip =
  /(?:^|[，。！,\s])(?:想|请|可以|直接|这题|我们|先|能否|麻烦|这道题|我|这一题)*(?:跳过(?:这[道个]?题)?|换一[道个]题|下一道?题|不想回答|不方便透露)(?:吧|了|吗|可以吗)?[。！？!?,，\s]*$/;
const stuck =
  /^(?:这个|这题|我|也|确实|真的|实在|完全|不太|，|,|\s)*(?:不会|不懂|不知道|不清楚|没学过|不了解|想不起来)/;
// 保留首答快照。旧题若已发生多轮追问，不从累计评分反推首答。
export function recordRounds(
  previous: Rounds | undefined,
  depth: number,
  turn: Turn,
): Rounds | undefined {
  if (depth === 0) return { first: averageScore(turn.scores), followups: [] };
  if (!previous || previous.followups.length !== depth - 1) return undefined;
  return { first: previous.first, followups: [...previous.followups, turn.responseScore] };
}

// 旧题的锚点可能同时列出统计口径、个人动作和发布流程。指标题只核实收益归因。
const attributionGoal = "同条件对照能否支持指标变化归因于本次优化";
export function verificationGoal(question: Question) {
  if (
    /归因|对照组|同条件对照/.test(question.followupAnchor) &&
    /指标|耗时|性能|P\d{2}|统计口径|响应时间|吞吐/i.test(question.skillTag + question.content)
  ) {
    return attributionGoal;
  }
  return question.followupAnchor.trim() || question.skillTag;
}

const stageLimit: Record<QuestionStage, number> = {
  opening: 1,
  experience: 1,
  deep: 4,
  core: 2,
  design: 3,
  behavioral: 2,
};

export function selectProbe(input: {
  real?: { stage: QuestionStage; index: number };
  question: Question;
  probe: Turn["probe"];
  answers: string[];
  asked: string[];
  used: number;
  total: number;
}): Turn["probe"] | null {
  const { question, probe, answers, asked, used, total } = input;
  const latest = answers.at(-1) ?? "";
  const depth = answers.length - 1;
  const stage = input.real?.stage;
  // 每道主问题释放一次额度，结余滚入后续题，禁止预支。
  if (input.real && used >= input.real.index + 1) return null;
  if (probe.goalState !== "open") return null;
  if (
    (stage === "opening" || stage === "experience") &&
    !["ownership", "clarify", "conflict", "simplify"].includes(probe.intent)
  )
    return null;
  const limit = stage
    ? stageLimit[stage]
    : /自我介绍/.test(question.skillTag + question.content)
      ? 1
      : question.type === "project"
        ? 4
        : question.type === "behavioral"
          ? 2
          : /场景设计|系统设计|架构设计|方案设计|核心技术/.test(question.skillTag + question.content)
            ? 3
            : 2;
  if (depth >= limit || used >= total || probe.intent === "move_on") return null;
  if (skip.test(latest.trim())) return null;
  if (
    stuck.test(latest.trim()) &&
    (probe.intent !== "simplify" || (depth > 0 && stuck.test(answers[depth - 1].trim())))
  )
    return null;
  const evidence = probe.evidence.trim();
  const target = probe.target.split(/[（(、，,；;？?。\n]|以及|(?<!参)与/)[0].trim();
  if (
    !evidence ||
    evidence.length > 100 ||
    !answers.some((a) => a.includes(evidence)) ||
    !target ||
    target.length > 16
  )
    return null;
  if (
    verificationGoal(question) === attributionGoal &&
    (probe.intent === "ownership" || /发布动作|发布流程|个人动作/.test(target))
  )
    return null;
  if (asked.some((q) => q.includes(target))) return null;
  if (
    probe.intent === "ownership" &&
    asked.some((q) => /亲自|亲手|你具体负责|你负责了哪些|你个人负责/.test(q))
  )
    return null;
  if (
    probe.intent === "verify" &&
    /统计口径|测量口径|测量方法|统计方法/.test(target) &&
    asked.some((q) => /口径|怎么统计|怎么测|如何统计|如何测/.test(q))
  )
    return null;
  if (probe.intent === "simplify" && !stuck.test(latest.trim()) && depth > 0) return null;
  return { ...probe, evidence, target };
}
/**
 * 编排器的确定性追问规则（唯一事实来源，模型不得决策）：
 * 显式 null 即换题，旧调用未提供策略时才沿用单次低分追问。
 */
export function decideNextAction(params: {
  probe?: Turn["probe"] | null;
  score: number;
  followupCount: number;
  isLastQuestion: boolean;
}): NextAction {
  if (
    params.probe === undefined
      ? params.score < FOLLOWUP_THRESHOLD && params.followupCount < 1
      : params.probe !== null
  ) {
    return { action: "followup" };
  }
  return params.isLastQuestion ? { action: "finish" } : { action: "next_question" };
}
