import { vi, it, expect } from "vitest";
import { evaluateAnswer } from "@/lib/agents/evaluator";
import { streamInterviewer } from "@/lib/agents/interviewer";
import { averageScore, decideNextAction } from "@/lib/orchestrator/state-machine";
import { probeInstructions } from "@/lib/agents/interviewer";
import { selectProbe } from "@/lib/orchestrator/state-machine";
vi.mock("@/lib/settings/service", () => ({
  getLlmConfig: async () => ({
    baseURL: process.env.LLM_BASE_URL,
    apiKey: process.env.LLM_API_KEY,
    chatModel: process.env.LLM_CHAT_MODEL,
    evalModel: process.env.LLM_EVAL_MODEL,
  }),
}));
const question = {
  content: "订单查询接口你具体做了哪些优化，效果如何？",
  type: "project" as const,
  skillTag: "接口优化",
  followupAnchor: "性能指标口径",
};
const cases = [
  "我通过慢查询日志定位到订单列表全表扫描，用 EXPLAIN 验证后新增用户和时间的联合索引，避免回表，再把热点订单放到 Redis，响应时间从800ms降到100ms。",
  "这块我没参与，不清楚，跳过这题吧。",
  "我负责优化，性能好了很多。",
  "这个我也不会，确实不知道。",
  "当时是 DBA 设计的索引，我只写了接口测试，没碰索引设计。",
  "压测时固定100并发请求同一批订单，预热后各测十分钟，取三轮P95中位数，原来800ms，现在100ms。我只负责加联合索引，没有加缓存。",
];
it.skipIf(process.env.MIRROR_LIVE_EVAL !== "1").concurrent.each(cases)(
  "case %s",
  async (answer) => {
    const history = [
      { role: "interviewer", content: question.content },
      ...(answer === cases[3]
        ? [
            { role: "candidate", content: "我不知道" },
            { role: "interviewer", content: "那你具体改过什么代码？" },
          ]
        : []),
    ];
    const transcript = [...history, { role: "candidate", content: answer }];
    const memory = answer === cases[4] ? "简历项目：订单查询。独立设计订单联合索引。" : undefined;
    const evaluation = await evaluateAnswer("mock", { question, transcript, memory });
    const score = averageScore(evaluation.scores);
    const probe = selectProbe({
      question,
      probe: evaluation.probe,
      answers: transcript.filter((m) => m.role === "candidate").map((m) => m.content),
      asked: history.filter((m) => m.role === "interviewer").map((m) => m.content),
      used: 0,
      total: 10,
    });
    const action = decideNextAction({
      probe,
      score,
      followupCount: history.length > 1 ? 1 : 0,
      isLastQuestion: false,
    }).action;
    const text = probe
      ? await new Response(
          (
            await streamInterviewer("mock", "followup", {
              question,
              reference: probe.intent === "conflict" ? memory : undefined,
              probe,
              history: transcript as { role: "candidate" | "interviewer"; content: string }[],
              followupText: probeInstructions("real", question, probe),
            })
          ).textStream.pipeThrough(new TextEncoderStream()),
        ).text()
      : "";
    console.log(JSON.stringify({ index: cases.indexOf(answer), score, action, probe, text }));
    const index = cases.indexOf(answer);
    if (index === 1 || index === 3) expect(action).toBe("next_question");
    if ([0, 2, 4].includes(index)) expect(action).toBe("followup");
    if (index === 4) expect(probe?.intent).toBe("conflict");
    if (index === 5) expect(probe?.intent).not.toBe("verify");
    if (probe) expect(text.match(/[？?]/g)).toHaveLength(1);
  },
  120000,
);
