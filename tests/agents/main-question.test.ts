import { expect, it, vi } from "vitest";
import { streamInterviewer } from "@/lib/agents/interviewer";
vi.mock("@/lib/settings/service", () => ({ getLlmConfig: async () => ({}) }));
vi.mock("@/lib/ai/provider", () => ({ getModel: () => ({}) }));
const chunks = vi.hoisted(() => ({
  parts: ["说回幂等，", "这套方案具体是怎么设计实现的？其中哪些", "关键部分是你亲自写的？"],
}));
vi.mock("ai", () => ({
  streamText: () => ({
    textStream: new ReadableStream<string>({
      start(controller) {
        for (const part of chunks.parts) controller.enqueue(part);
        controller.close();
      },
    }),
  }),
}));
it.each([
  ["主问题跨流式片段也只展示第一问", chunks.parts, "说回幂等，这套方案具体是怎么设计实现的？"],
  [
    "两个问点共用问号",
    ["前后对比的统计数据来自哪", "里，统计周期是多长？"],
    "前后对比的统计数据来自哪里？",
  ],
  ["空白输出退回原题", [" "], "幂等方案"],
] as const)("%s", async (_, parts, expected) => {
  chunks.parts = [...parts];
  const result = await streamInterviewer("u", "ask", {
    question: { type: "project", content: "幂等方案", skillTag: "幂等", followupAnchor: "边界" },
    history: [{ role: "candidate", content: "我做过幂等" }],
    followupText: null,
  });
  expect(await new Response(result.textStream.pipeThrough(new TextEncoderStream())).text()).toBe(
    expected,
  );
});
