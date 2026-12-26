import { assessment, usesStar } from "@/lib/orchestrator/rubric";
import { vi, it, expect } from "vitest";
import { generateText } from "ai";
import { getModel } from "@/lib/ai/provider";
import { getLlmConfig } from "@/lib/settings/service";
import { generateNextQuestion } from "@/lib/agents/question-setter";
import { evaluateAnswer } from "@/lib/agents/evaluator";
import { answerCandidate, streamInterviewer, probeInstructions } from "@/lib/agents/interviewer";
import { generateReport } from "@/lib/agents/report-writer";
import {
  recordRounds,
  averageScore,
  selectProbe,
  interviewMemory,
} from "@/lib/orchestrator/state-machine";
import { decideRealNextAction, questionStage } from "@/lib/orchestrator/real-mode";
import { deriveChatMessages, toAgentRole } from "@/lib/interview/mappers";
import type { Question, Evaluation, Rounds } from "@/lib/ai/schemas";
vi.mock("@/lib/settings/service", () => ({
  getLlmConfig: async () => ({
    baseURL: process.env.LLM_BASE_URL,
    apiKey: process.env.LLM_API_KEY,
    chatModel: process.env.LLM_CHAT_MODEL,
    evalModel: process.env.LLM_EVAL_MODEL,
  }),
}));

it.skipIf(process.env.MIRROR_FULL_EVAL !== "1")(
  "真实模型从自我介绍到反问、复盘",
  async () => {
    const position = "Java 后端工程师",
      jdText = "负责订单系统，使用 Spring Boot、MySQL、Redis，参与代码评审。";
    const profile = {
      summary: "两年后端经验",
      skills: ["Java", "MySQL", "Redis"],
      projects: [
        {
          name: "订单服务",
          highlights: [
            "负责订单查询优化，加入联合索引，P95 从800ms降至100ms",
            "负责下单幂等与团队代码评审",
          ],
        },
      ],
      experiences: [],
    };
    const questions: Question[] = [],
      evaluations: (Evaluation & { rounds?: Rounds })[] = [];
    const rows: { id: string; role: string; content: string; question_id: string }[] = [];
    const candidate = getModel("interviewer", await getLlmConfig("mock"));
    let done = false;
    for (let i = 0; i < 10 && !done; i++) {
      const recent = interviewMemory(rows, String(i - 1));
      const history = recent.current.map((m) => ({ role: toAgentRole(m.role), content: m.content }));
      const question = await generateNextQuestion("mock", {
        position,
        jdText,
        profile,
        target: 10,
        difficulty: "medium",
        askedQuestions: questions.map(({ content, skillTag }) => ({ content, skillTag })),
        memory: JSON.stringify({
          prior: recent.prior,
          coverage: questions.map((q, k) => ({
            skill: q.skillTag,
            score: averageScore(evaluations[k].scores),
          })),
        }),
        lastExchange: i
          ? { question: questions[i - 1].content, answer: JSON.stringify(history) }
          : undefined,
      });
      questions.push(question);
      const transcript: typeof history = [];
      const add = (role: string, content: string) => {
        rows.push({ id: String(rows.length), role, content, question_id: String(i) });
        transcript.push({ role: toAgentRole(role), content });
      };
      let probe: ReturnType<typeof selectProbe> = null;
      do {
        const response = await streamInterviewer("mock", probe ? "followup" : "ask", {
          question,
          history: probe ? transcript : history,
          probe: probe ?? undefined,
          reference:
            probe?.intent === "conflict"
              ? JSON.stringify({
                  position,
                  projects: profile.projects,
                  experiences: [],
                  prior: recent.prior,
                })
              : undefined,
          followupText: probe ? probeInstructions("real", question, probe) : null,
        });
        const text = await new Response(response.textStream.pipeThrough(new TextEncoderStream())).text();
        expect(text.trim()).toBeTruthy();
        expect(text.match(/[？?]/g)?.length ?? 0).toBeLessThanOrEqual(1);
        console.log(questionStage(i), text);
        add("interviewer", text);
        const { text: answer } = await generateText({
          model: candidate,
          instructions: "扮演模拟候选人，紧扣最后一个问题，用80字以内给出具体、专业、一致的口头回答。",
          prompt: JSON.stringify({ profile, transcript, prior: recent.prior }),
        });
        expect(answer.trim()).toBeTruthy();
        add(probe ? "followup" : "candidate", answer);
        const memory = interviewMemory(rows, String(i));
        const e = await evaluateAnswer("mock", {
          question,
          stage: questionStage(i),
          transcript,
          memory: JSON.stringify({
            position,
            projects: profile.projects,
            experiences: [],
            prior: memory.prior,
          }),
        });

        expect(e.starCompleteness !== null).toBe(usesStar(assessment(question, questionStage(i))));
        const answers = transcript.filter((m) => m.role === "candidate").map((m) => m.content);
        const rounds = recordRounds(evaluations[i]?.rounds, answers.length - 1, e);
        evaluations[i] = {
          scores: e.scores,
          strengths: e.strengths,
          improvements: e.improvements,
          starCompleteness: e.starCompleteness,
          rounds,
        };
        expect(rounds?.followups.length).toBe(answers.length - 1);
        expect(memory.used).toBeLessThanOrEqual(i + 1);
        probe = selectProbe({
          real: { stage: questionStage(i), index: i },
          question,
          probe: e.probe,
          answers,
          asked: transcript.filter((m) => m.role === "interviewer").map((m) => m.content),
          used: memory.used,
          total: 10,
        });
        const decision = decideRealNextAction({
          probe,
          score: averageScore(e.scores),
          followupCount: answers.length - 1,
          composites: evaluations.map((e) => averageScore(e.scores)),
        });
        done = decision.action.action === "finish";
      } while (probe);
    }
    expect(done).toBe(true);
    expect(questions).toHaveLength(10);
    expect(interviewMemory(rows).used).toBeLessThanOrEqual(10);
    const reply = await answerCandidate("mock", position, jdText, "岗位需要参加代码评审吗？");
    expect(reply).toContain("评审");
    const messages = deriveChatMessages(rows, new Map(questions.map((_, i) => [String(i), i])));
    const report = await generateReport("mock", {
      position,
      questionContents: questions.map((q) => q.content),
      evaluations,
      kinds: questions.map((q, i) => assessment(q, questionStage(i))),
      messages,
    });
    console.log({ count: questions.length, reply, report });
    expect(report.strengths + report.improvements).toMatch(/第 \d+ 题/);
  },
  900000,
);
