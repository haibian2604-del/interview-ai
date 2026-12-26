import { expect, it } from "vitest";
import {
  verificationGoal,
  recordRounds,
  interviewMemory,
  selectProbe,
  decideNextAction,
} from "@/lib/orchestrator/state-machine";
import { decideRealNextAction, questionStage } from "@/lib/orchestrator/real-mode";
import { recoverEvaluation } from "@/lib/agents/evaluator";
import { singleProbe } from "@/lib/agents/interviewer";

const question = {
  type: "project" as const,
  skillTag: "优化",
  content: "你做了什么？",
  followupAnchor: "耗时",
};
const probe = {
  goalState: "open" as const,
  intent: "verify" as const,
  evidence: "100ms",
  target: "统计口径",
};
const input = { question, probe, answers: ["耗时100ms"], asked: [] as string[], used: 0, total: 10 };

it("高分仍能核实，低分也能收尾", () => {
  expect(decideNextAction({ probe, score: 1, followupCount: 2, isLastQuestion: true }).action).toBe(
    "followup",
  );
  expect(
    decideRealNextAction({ probe: null, score: 0, followupCount: 0, composites: Array(10).fill(0.8) })
      .action.action,
  ).toBe("finish");
});
it("跳过、重复卡住或全场预算耗尽时收手", () => {
  expect(selectProbe({ ...input, answers: ["100ms，跳过这题吧。"] })).toBeNull();
  const simplified = {
    ...input,
    probe: {
      goalState: "open" as const,
      intent: "simplify" as const,
      evidence: "不会",
      target: "个人分工",
    },
  };
  expect(selectProbe({ ...simplified, answers: ["我不会"] })).toBeTruthy();
  expect(selectProbe({ ...simplified, answers: ["我不知道", "这个我也不会"] })).toBeNull();
  expect(selectProbe({ ...input, used: 10 })).toBeNull();
});
it("不根据虚构证据或重复目标追问", () => {
  expect(selectProbe({ ...input, answers: ["效果很好"] })).toBeNull();
  expect(selectProbe({ ...input, asked: ["统计口径是什么？"] })).toBeNull();
  expect(selectProbe({ ...input, asked: ["按什么周期和数据来源口径计算的？"] })).toBeNull();
  expect(selectProbe({ ...input, probe: { ...probe, target: "" } })).toBeNull();
});
it.each([
  ["自我介绍", 1],
  ["基础", 2],
  ["系统设计", 3],
  ["核心技术", 3],
  ["项目", 4],
] as const)("限制%s的深度", (skillTag, limit) => {
  const q = { ...question, type: skillTag === "项目" ? question.type : ("skill" as const), skillTag };
  const at = (count: number) =>
    selectProbe({ ...input, question: q, answers: Array(count + 1).fill("100ms") });
  expect(at(limit - 1)).toEqual(probe);
  expect(at(limit)).toBeNull();
});
it("重建时区分追问与回答，隔离当前题", () => {
  const rows = [
    "interviewer",
    "candidate",
    "interviewer",
    "followup",
    "interviewer",
    "followup",
    "interviewer",
  ].map((role, i) => ({ role, content: String(i), question_id: i === 6 ? "b" : "a" }));
  expect(interviewMemory(rows, "b")).toEqual({
    used: 2,
    current: [rows[6]],
    prior: [{ topic: "0", answers: ["1", "3", "5"], probes: ["2", "4"] }],
  });
});
it("过滤复合问题和多余问句", () => {
  expect(singleProbe("建在哪几个字段上，顺序是怎么定的？", probe)).toBe("这个数据是怎么统计出来的？");
  expect(singleProbe("如何测量，多少并发？", probe)).toBe("这个数据是怎么统计出来的？");
  expect(singleProbe("怎么测的？谁做的？", probe)).toBe("怎么测的？");
});
it("格式异常只能恢复完整合法评分", () => {
  const scores = { depth: 0.7, communication: 0.8, relevance: 0.8, structure: 0.6 };
  const raw =
    JSON.stringify({ scores, starCompleteness: 0.5, strengths: "清晰", improvements: "细化" }) +
    ',"probe":{}';
  expect(recoverEvaluation(raw)).toMatchObject({ scores, probe: { intent: "move_on" } });
  expect(recoverEvaluation(raw.replace("0.7", "7"))).toBeUndefined();
});
it("出现冲突时点出差异，避免原样重问", () => {
  expect(singleProbe("谁做的？", { ...probe, intent: "conflict" })).toContain("出入");
});
it("经历概述不提前进入多轮项目深挖", () => {
  const ownership = { ...probe, intent: "ownership" as const };
  expect(selectProbe({ ...input, real: { stage: "experience", index: 1 } })).toBeNull();
  expect(selectProbe({ ...input, real: { stage: "experience", index: 1 }, probe: ownership })).toEqual(
    ownership,
  );
  expect(
    selectProbe({
      ...input,
      real: { stage: "experience", index: 1 },
      probe: ownership,
      asked: ["哪些环节是你亲自设计的？"],
    }),
  ).toBeNull();
  expect(
    selectProbe({
      ...input,
      real: { stage: "experience", index: 1 },
      probe: ownership,
      answers: ["100ms", "我负责优化"],
    }),
  ).toBeNull();
  expect(
    selectProbe({ ...input, real: { stage: "deep", index: 2 }, answers: ["100ms", "我负责优化"] }),
  ).toEqual(probe);
});
it.each([10, 15, 20])("持续建议追问时，%i 题均有机会，上一题不预支", (total) => {
  let used = 0;
  for (let index = 0; index < total; index++) {
    const real = { stage: questionStage(index, total), index };
    const next = { ...input, real, total, probe: { ...probe, intent: "clarify" as const } };
    expect(selectProbe({ ...next, used })).toBeTruthy();
    used++;
    expect(selectProbe({ ...next, used, answers: ["100ms", "补充"] })).toBeNull();
  }
});
it("未用额度滚入后续，基础阶段不受项目题标签影响", () => {
  const real = { stage: "core" as const, index: 4 };
  expect(selectProbe({ ...input, real, used: 3, answers: ["100ms", "补充"] })).toEqual(probe);
  expect(selectProbe({ ...input, real, used: 4, answers: ["100ms", "补充", "再补充"] })).toBeNull();
});
it.each(["resolved", "unrelated"] as const)("目标状态 %s 时不追发布流程", (goalState) => {
  expect(selectProbe({ ...input, probe: { ...probe, goalState, target: "上线发布动作" } })).toBeNull();
});

it("独立保留首答、每次追问应对和最终表现，缺失历史不倒推", () => {
  const turn = {
    scores: { relevance: 0.6, depth: 0.6, structure: 0.6, communication: 0.6 },
    probe,
    responseScore: null,
    starCompleteness: 0,
    strengths: "",
    improvements: "",
  };
  const first = recordRounds(undefined, 0, turn);
  const second = recordRounds(first, 1, {
    ...turn,
    responseScore: 0.92,
    scores: { ...turn.scores, depth: 1 },
  });
  expect(recordRounds(second, 2, turn)).toEqual({ first: 0.6, followups: [0.92, null] });
  expect(first?.followups).toEqual([]);
  expect(recordRounds(undefined, 1, turn)).toBeUndefined();
});

it("旧指标题中发布动作不能替代收益归因", () => {
  const metric = {
    ...question,
    skillTag: "查询优化指标口径",
    followupAnchor: "索引上线发布动作，以及是否有对照组支撑个人归因",
  };
  expect(verificationGoal(metric)).toContain("同条件对照");
  expect(
    selectProbe({ ...input, question: metric, probe: { ...probe, target: "上线发布动作" } }),
  ).toBeNull();
  expect(
    selectProbe({ ...input, question: metric, probe: { ...probe, target: "同窗口对照组" } }),
  ).toBeTruthy();
});
it("原幂等题的兜底话术直接追具体问题，避免念出内部目标", () => {
  const targets = [
    "冲突后查询原订单的事务边界",
    "查得原订单后如何校验同一请求",
    "并发未提交时查不到原订单",
    "上线前后数据库请求占比",
  ];
  const texts = targets.map((target) =>
    singleProbe("能展开说说" + target + "吗？", { ...probe, target }),
  );
  expect(new Set(texts).size).toBe(4);
  expect(texts[0]).toContain("写入事务");
  expect(texts[1]).toContain("两次请求");
  expect(texts[2]).toContain("还没提交");
  expect(texts[3]).toContain("各是多少");
});
it("冲突兜底引用可核实的短句，重复时换问法", () => {
  const p = { ...probe, intent: "conflict" as const, evidence: "索引是 DBA 设计的，我只做测试" };
  const first = singleProbe("", p);
  expect(first).toContain("索引是 DBA 设计的");
  expect(singleProbe(first, p, [first])).not.toBe(first);
});

it("故障兜底保留候选人刚说的操作", () => {
  const text = singleProbe("", {
    ...probe,
    intent: "failure",
    target: "预扣流水读取失败",
    evidence: "从数据库读取预扣流水，再核对库存",
  });
  expect(text).toContain("从数据库读取预扣流水");
  expect(text).not.toContain("如果这里出了问题");
});
