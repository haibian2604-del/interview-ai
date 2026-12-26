import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/interview/answer/route";
import { INVITATION } from "@/lib/orchestrator/real-mode";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { evaluateAnswer } from "@/lib/agents/evaluator";
vi.mock("@/lib/supabase/server", () => ({
  requireUser: async () => ({ id: "u" }),
  createSupabaseServerClient: vi.fn(),
}));
vi.mock("@/lib/agents/evaluator", () => ({ evaluateAnswer: vi.fn() }));
vi.mock("@/lib/interview/scores", () => ({ loadCompositeScores: async () => Array(10).fill(0.8) }));

it("计分结束后刷新可恢复反问，跳过不再评分，完成后不可重复提交", async () => {
  const interview = {
    id: "i",
    status: "in_progress",
    mode: "real",
    current_question_index: 9,
    target_questions: 10,
  };
  const rows: { role: string; content: string; question_id: string | null }[] = [];
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: () => ({
        data:
          table === "interviews"
            ? interview
            : {
                id: "q",
                content: "讲一次协作",
                type: "behavioral",
                skill_tag: "协作",
                followup_anchor: "冲突",
              },
      }),
      single: () => ({ data: { id: "m" } }),
      order: () => ({ data: rows.slice() }),
      update: (data: object) => {
        Object.assign(interview, data);
        return query;
      },
      insert: (data: typeof rows | (typeof rows)[number]) => {
        rows.push(...[data].flat());
        return query;
      },
      upsert: () => ({ error: null }),
    };
    return query;
  };
  vi.mocked(createSupabaseServerClient).mockResolvedValue({ from } as unknown as Awaited<
    ReturnType<typeof createSupabaseServerClient>
  >);
  vi.mocked(evaluateAnswer).mockResolvedValue({
    scores: { relevance: 0.8, depth: 0.8, communication: 0.8, structure: 0.8 },
    strengths: "",
    improvements: "",
    starCompleteness: 0.8,
    responseScore: null,
    probe: { goalState: "resolved", intent: "move_on", target: "", evidence: "" },
  });
  const send = (closing: boolean) =>
    POST(
      new Request("http://localhost/api/interview/answer", {
        method: "POST",
        body: JSON.stringify({
          interviewId: "i",
          answer: closing ? "暂时没有。" : "我负责沟通",
          closing,
        }),
      }),
    );
  expect((await send(true)).status).toBe(409);
  const invite = await send(false);
  expect(invite.headers.get("X-Interview-Action")).toBe("invite");
  expect(await invite.text()).toBe(INVITATION);
  expect(interview.status).toBe("in_progress");
  expect((await send(false)).status).toBe(409);
  const finish = await send(true);
  expect(await finish.text()).toContain("谢谢");
  expect(finish.headers.get("X-Interview-Scores")).toBeNull();
  expect(interview.status).toBe("completed");
  expect(rows.map((m) => m.question_id)).toEqual(["q", null, null, null]);
  expect((await send(true)).status).toBe(409);
  expect(evaluateAnswer).toHaveBeenCalledTimes(1);
});
