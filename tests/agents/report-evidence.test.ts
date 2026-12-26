import { expect, it } from "vitest";
import { buildReportMessages, assembleReport } from "@/lib/agents/report-writer";
import { deriveChatMessages } from "@/lib/interview/mappers";
const messages = deriveChatMessages(
  ["candidate", "interviewer", "followup", "interviewer", "candidate"].map((role, i) => ({
    role,
    id: String(i),
    content: ["优化了查询", "怎么测的？", "压测三次取中位数", "邀请反问", "团队多大？"][i],
    question_id: i < 3 ? "q" : null,
  })),
  new Map([["q", 0]]),
);
const input = {
  position: "后端",
  questionContents: ["如何优化？"],
  messages,
  evaluations: [
    {
      scores: { relevance: 0.8, depth: 0.4, structure: 0.6, communication: 1 },
      strengths: "",
      improvements: "",
      starCompleteness: 0.5,
    },
  ],
};
it("按候选人回答编号，保留追问上下文且排除反问", () => {
  const text = buildReportMessages(input)[1].content;
  expect(text).toContain("怎么测的？");
  expect(text).toContain('"turn":2');
  expect(text).not.toContain("团队多大");
});
it("依据逐题分计分，直接提取追问回答，丢弃不存在的引用", () => {
  const report = assembleReport(input, {
    summary: "总结",
    strengths: [{ question: 1, turn: 2, comment: "有测量依据" }],
    improvements: [{ question: 2, turn: 1, comment: "无效结论" }],
  });
  expect(report.overallScore).toBe(70);
  expect(report.dimensionScores.depth).toBe(40);
  expect(report.strengths).toContain("第 1 题 · 追问 1「压测三次取中位数」");
  expect(report.improvements).not.toContain("无效结论");
});

it("从综合分析展开对应追问和完整回答", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { Review } = await import("@/components/report/review");
  const html = renderToStaticMarkup(
    createElement(Review, {
      rows: [{ idx: 0, content: "题干", score: 0.7, messages }],
      strengths: "第 1 题 · 追问 1「压测…」",
      improvements: "旧报告原文",
    }),
  );
  expect(html).toContain("怎么测的？");
  expect(html).toContain("压测三次取中位数");
  expect(html).toContain("旧报告原文");
  expect(html).not.toContain("团队多大");
});

it("真实失败样例：禁止从话术断言经历真实或将未考察当成能力不足", () => {
  const report = assembleReport(input, {
    summary: "整体看候选人岗位经验真实，回答切题度高。追问后说明了测量方法。",
    strengths: [{ question: 1, turn: 2, comment: "可以确认做过这个项目。补充了压测次数。" }],
    improvements: [{ question: 1, turn: 1, comment: "候选人不具备系统设计能力。" }],
  });
  expect(report.summary).toBe("追问后说明了测量方法。");
  expect(report.strengths).toContain("补充了压测次数");
  expect(JSON.stringify(report)).not.toMatch(/经验真实|确认做过|不具备/);
});

it("不展示模型误算的面试题数和追问次数", () => {
  const report = assembleReport(input, {
    summary: "本次面试共9题，候选人均有作答，未出现跳过；其中4题有追问。整体相关性较强。",
    strengths: [],
    improvements: [],
  });
  expect(report.summary).toBe("整体相关性较强。");
});

const linkedInput = {
  position: "后端",
  questionContents: ["你负责哪些工作？", "讲一次方案分歧"],
  evaluations: [input.evaluations[0], input.evaluations[0]],
  messages: deriveChatMessages(
    [
      { id: "1", question_id: "a", role: "candidate", content: "我参与代码评审。" },
      {
        id: "2",
        question_id: "b",
        role: "candidate",
        content: "评审时我用压测结果说明联合索引的效果。",
      },
    ],
    new Map([
      ["a", 0],
      ["b", 1],
    ]),
  ),
};

it("跨题补充可展开两侧原文，建议按影响排序", async () => {
  const report = assembleReport(linkedInput, {
    summary: "复盘",
    strengths: [],
    improvements: [
      { question: 1, turn: 1, priority: "进阶", comment: "精简开场" },
      {
        question: 1,
        turn: 1,
        priority: "优先",
        comment: "后文补充了评审案例，建议说明验证结果。",
        related: { question: 2, turn: 1, relation: "补充" },
      },
    ],
  });
  expect(report.improvements).toMatch(/^建议 1 · 优先/);
  expect(report.improvements).toContain(
    "补充证据 · 第 2 题 · 首答「评审时我用压测结果说明联合索引的效果。」",
  );
  expect(report.improvements).toContain("建议 2 · 进阶");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { Review } = await import("@/components/report/review");
  const rows = linkedInput.questionContents.map((content, idx) => ({
    idx,
    content,
    score: 0.7,
    messages: linkedInput.messages.filter((m) => m.questionIdx === idx),
  }));
  const html = renderToStaticMarkup(
    createElement(Review, { rows, strengths: "", improvements: report.improvements }),
  );
  expect(html).toContain("查看第 1 题首答原文");
  expect(html).toContain("查看第 2 题首答原文");
});

it("矛盾只标待澄清，无效或同题的跨题引用不展示", () => {
  const report = assembleReport(linkedInput, {
    summary: "复盘",
    strengths: [],
    improvements: [2, 1, 7].map((question) => ({
      question: 1,
      turn: 1,
      comment: "核对口径" + question,
      related: { question, turn: 1, relation: "待澄清" as const },
    })),
  });
  expect(report.improvements).toContain("待澄清证据 · 第 2 题");
  expect(report.improvements).not.toMatch(/核对口径[17]/);
});

it("技术题不把历史 STAR 值交给报告模型", () => {
  const text = buildReportMessages({ ...input, kinds: ["skill"] })[1].content;
  expect(text).not.toContain("starCompleteness");
  expect(text).toContain("适用条件");
});

it("跨题核对独立于三条建议，不改变计分", () => {
  const report = assembleReport(linkedInput, {
    summary: "复盘",
    links: [
      {
        question: 1,
        turn: 1,
        comment: "后续已给出评审案例",
        related: { question: 2, turn: 1, relation: "补充" },
      },
    ],
    strengths: [],
    improvements: [],
  });
  expect(report.summary).toContain("跨题核对\n第 1 题");
  expect(report.summary).toContain("补充证据 · 第 2 题");
  expect(report.overallScore).toBe(70);
});
