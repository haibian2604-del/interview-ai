import { z } from "zod";

const score01 = z.number().min(0).max(1);
const score100 = z.number().min(0).max(100);

export const ResumeProfileSchema = z.object({
  summary: z.string(),
  skills: z.array(z.string()),
  experiences: z.array(
    z.object({
      company: z.string(),
      title: z.string(),
      highlights: z.array(z.string()),
    }),
  ),
  projects: z.array(z.object({ name: z.string(), highlights: z.array(z.string()) })),
});
export type ResumeProfile = z.infer<typeof ResumeProfileSchema>;

export const QuestionSchema = z.object({
  content: z.string(),
  type: z.enum(["skill", "project", "behavioral"]),
  skillTag: z.string(),
  followupAnchor: z.string(),
});
export type Question = z.infer<typeof QuestionSchema>;

export const QuestionSetSchema = z.object({
  questions: z.array(QuestionSchema).min(1).max(10),
});

const evalScores = z.object({
  relevance: score01,
  depth: score01,
  structure: score01,
  communication: score01,
});

// 存在 evaluations.scores 的 JSONB 内，旧记录没有分轮数据。
export const RoundsSchema = z.object({
  first: score01,
  followups: z.array(score01.nullable()),
});
export type Rounds = z.infer<typeof RoundsSchema>;

export const EvaluationSchema = z.object({
  scores: evalScores,
  starCompleteness: score01.nullable(),
  strengths: z.string(),
  improvements: z.string(),
});
export type Evaluation = z.infer<typeof EvaluationSchema>;

// 仅用于本轮决策，历史评估和报告继续使用 EvaluationSchema。
export const TurnSchema = EvaluationSchema.extend({
  // 部分网关会省略不适用的空字段。
  starCompleteness: score01.nullable().default(null),
  responseScore: score01.nullable(),
  probe: z.object({
    goalState: z.enum(["open", "resolved", "unrelated"]),
    intent: z.enum([
      "move_on",
      "clarify",
      "principle",
      "deepen",
      "failure",
      "tradeoff",
      "verify",
      "ownership",
      "conflict",
      "simplify",
    ]),
    evidence: z.string(),
    target: z.string(),
  }),
});
export type Turn = z.infer<typeof TurnSchema>;

export const ReportSchema = z.object({
  overallScore: score100,
  dimensionScores: z.object({
    relevance: score100,
    depth: score100,
    structure: score100,
    communication: score100,
  }),
  summary: z.string(),
  strengths: z.string(),
  improvements: z.string(),
});
export type Report = z.infer<typeof ReportSchema>;

/** 纠错重试时给模型的逐字段结构骨架（字段名逐字、值仅示意） */
export const SCHEMA_SHAPE_HINTS = {
  resumeProfile:
    '{"summary":"一句话概述","skills":["技能"],"experiences":[{"company":"公司","title":"职位","highlights":["要点"]}],"projects":[{"name":"项目名","highlights":["要点"]}]}',
  questionSet:
    '{"questions":[{"content":"题目原文","type":"skill 或 project 或 behavioral 之一","skillTag":"考察点","followupAnchor":"值得追问的具体方向"}]}',
  evaluation:
    '{"scores":{"relevance":0.8,"depth":0.6,"structure":0.7,"communication":0.9},"starCompleteness":0.5,"strengths":"亮点","improvements":"不足与具体改法"}',
  question:
    '{"content":"题目原文","type":"skill 或 project 或 behavioral 之一","skillTag":"考察点","followupAnchor":"值得追问的具体方向"}',
} as const;
