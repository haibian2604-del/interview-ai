"use client";
import { INVITATION } from "@/lib/orchestrator/real-mode";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
import { Textarea } from "@/components/ui/textarea";
import Link from "next/link";
import { ArrowLeft, ArrowUp, ListChecks } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { QuestionProgress } from "@/components/interview/question-progress";
import { MarkdownContent } from "@/components/interview/markdown-content";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { VoiceInputButton } from "@/components/voice/voice-input-button";
import { useVoiceRecorder } from "@/lib/voice/use-voice-recorder";
import { COPY } from "@/lib/copy";
import { practiceFlow, type ChatMessage, type StampData } from "@/lib/interview/mappers";

const DIMENSION_KEYS = ["relevance", "depth", "structure", "communication"] as const;
type DimensionKey = (typeof DIMENSION_KEYS)[number];

type InterviewStatus = "draft" | "generating" | "ready" | "in_progress" | "completed" | "abandoned";

export type ChatStreamProps = {
  interviewId: string;
  position: string;
  initialStatus: InterviewStatus;
  initialCurrentIndex: number;
  initialMessages: ChatMessage[];
  difficulty: string;
  questions: { id?: string; content: string; skillTag: string }[];
  initialStamps: Record<number, StampData>;
  initialFollowupIdxs: number[];
  mode: "practice" | "real";
  /** real 模式的目标题数（创建时选定 10/15/20）；practice 忽略 */
  targetQuestions: number;
};

function parseScoresHeader(value: string | null): StampData | null {
  if (!value) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { scores, starCompleteness } = parsed as {
    scores?: Record<string, unknown>;
    starCompleteness?: unknown;
  };
  if (!scores || (starCompleteness !== null && typeof starCompleteness !== "number")) return null;
  const result = {} as Record<DimensionKey, number>;
  for (const key of DIMENSION_KEYS) {
    const v = scores[key];
    if (typeof v !== "number") return null;
    result[key] = v;
  }
  return { scores: result, starCompleteness };
}

function ChatBubble({ message }: { message: ChatMessage }) {
  const copy = COPY.interview;
  if (message.role === "interviewer") {
    // 面试官 = 黑墨笔迹（印刷体），Markdown 渲染（粗体/列表/代码按评分簿世界规则）
    return (
      <li className="min-w-0 max-w-[52rem] py-1 [overflow-wrap:anywhere] [&_pre]:whitespace-pre [&_table]:block [&_table]:overflow-x-auto">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span className="mirror-mark text-2xl" />
          {copy.examinerLabel}
          {message.isFollowupQuestion && <span className="tag text-ink-blue">{copy.followupTag}</span>}
        </p>
        {message.content ? (
          <div className="mt-1.5">
            <MarkdownContent content={message.content} />
          </div>
        ) : (
          <p className="mt-1.5 text-[15px] leading-7 text-ink/40">……</p>
        )}
      </li>
    );
  }
  // 候选人 = 蓝墨作答（含追问轮回答），原文渲染不解析
  return (
    <li className="flex justify-end">
      <div className="min-w-0 max-w-[min(92%,44rem)] rounded-3xl bg-ink/5 px-4 py-3 [overflow-wrap:anywhere] [&_pre]:whitespace-pre">
        <span className="sr-only">{copy.candidateLabel}</span>
        {/^ {0,3}```/m.test(message.content) ? (
          <div className="mt-1.5 [&_table]:block [&_table]:overflow-x-auto">
            <MarkdownContent content={message.content} />
          </div>
        ) : (
          <p className="whitespace-pre-wrap text-[15px] leading-7">{message.content}</p>
        )}
      </div>
    </li>
  );
}

function Feedback({ data, id }: { data: StampData; id?: string }) {
  const [notes, setNotes] = useState<{ strengths: string; improvements: string } | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <li>
      <details
        className="rounded-2xl bg-white px-4 py-3 text-sm"
        onToggle={async (event) => {
          if (!event.currentTarget.open || notes || !id) return;
          setFailed(false);
          const result = await createSupabaseBrowserClient()
            .from("evaluations")
            .select("strengths,improvements")
            .eq("question_id", id)
            .single();
          if (result.error) setFailed(true);
          else setNotes(result.data);
        }}
      >
        <summary className="font-medium text-ink-blue">本题反馈</summary>
        <div className="my-3 flex flex-wrap gap-3">
          {DIMENSION_KEYS.map((k) => (
            <span key={k}>
              {COPY.interview.dimensions[k]} {Math.round(data.scores[k] * 100)}
            </span>
          ))}
          {data.starCompleteness !== null && <span>STAR 完整度 {Math.round(data.starCompleteness * 100)}%</span>}
        </div>
        {notes ? (
          <div className="space-y-2 leading-6">
            <p>亮点 · {notes.strengths}</p>
            <p>建议 · {notes.improvements}</p>
          </div>
        ) : failed ? (
          "加载失败，请收起后重试。"
        ) : (
          "正在加载建议…"
        )}
      </details>
    </li>
  );
}
const subscribeNever = () => () => {};
const getMounted = () => true;
const getServerMounted = () => false;

export function ChatStream(props: ChatStreamProps) {
  const copy = COPY.interview;
  const router = useRouter();
  const { interviewId } = props;

  const [status, setStatus] = useState<InterviewStatus>(props.initialStatus);
  const [messages, setMessages] = useState<ChatMessage[]>(props.initialMessages);
  const [stamps, setStamps] = useState<Record<number, StampData>>(props.initialStamps);

  const [followupIdxs, setFollowupIdxs] = useState<number[]>(props.initialFollowupIdxs);
  const [currentIndex, setCurrentIndex] = useState(props.initialCurrentIndex);
  // 真实面试下题目现场渐进而来：questions 从只读 prop 变为可追加的本地 state
  const [questionList, setQuestionList] = useState(props.questions);
  const [draft, setDraft] = useState("");
  const [progressOpen, setProgressOpen] = useState(false);
  const workspaceRef = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [pendingGeneration, setPendingGeneration] = useState(false);
  const [abandonConfirmOpen, setAbandonConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextError, setNextError] = useState<string | null>(null);
  // 提交作答后、考官开口前的评估空窗指示（服务端批改约 5-10s）
  const [thinking, setThinking] = useState(false);

  // SSR/水合首帧为 false，水合完成后 true（见上方 subscribeNever 注释）
  const voiceMounted = useSyncExternalStore(subscribeNever, getMounted, getServerMounted);
  const voice = useVoiceRecorder({
    onTranscribed: (text) =>
      setDraft((prev) => (prev.trim() === "" ? text : `${prev.trimEnd()}\n${text}`)),
    onError: (message) => setError(message),
  });

  const startedRef = useRef(false);
  const localIdRef = useRef(0);
  const scrollRef = useRef<HTMLOListElement | null>(null);

  const isAbandoned = status === "abandoned";
  const isCompleted = status === "completed";
  const closing = props.mode === "real" && messages.some(
    (m) => m.questionIdx === null && m.role === "interviewer" && m.content === INVITATION,
  );
  const ended = isAbandoned || isCompleted;
  // 进行中的真实面试显示目标题量，结束后按实际出题数收口。
  const targetCount =
    props.mode === "real" && !isCompleted && !closing ? props.targetQuestions : questionList.length;
  // 派生信号：answer 已把 currentIndex 推进到「尚未生成的题」（>= 已生成题数），
  // 这正是「需要现场生成下一题」的确定性判定（live 接续与刷新恢复共用）
  const shouldGenerate =
    props.mode === "real" && status === "in_progress" && currentIndex >= questionList.length && !ended;
  const safeIndex = Math.min(currentIndex, Math.max(targetCount - 1, 0));
  const currentQuestion = questionList[safeIndex];
  const inputDisabled =
    busy ||
    status === "ready" ||
    ended ||
    status === "draft" ||
    status === "generating" ||
    pendingGeneration ||
    (props.mode === "real" && !currentQuestion);

  const nextLocalId = () => `local-${interviewId}-${++localIdRef.current}`;

  // 卷面跟随滚动：仅当用户本就停在近底时才跟新内容（打字机/新气泡），
  // 上滑回读历史不被逐帧拽回底部；提交作答时置回 true 强制跟一次
  const nearBottomRef = useRef(true);
  useEffect(() => {
    const list = scrollRef.current;
    if (list && nearBottomRef.current) list.scrollTop = list.scrollHeight;
  }, [messages, error, currentIndex, currentQuestion, thinking, pendingGeneration, nextError, ended]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const workspace = workspaceRef.current;
    if (!viewport || !workspace) return;
    // Mobile keyboards can resize only the visual viewport.
    const resize = () => {
      if (viewport.scale === 1) {
        workspace.style.setProperty("--workspace-height", `${viewport.height}px`);
      } else {
        workspace.style.removeProperty("--workspace-height");
      }
      const list = scrollRef.current;
      if (list && nearBottomRef.current) list.scrollTop = list.scrollHeight;
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => viewport.removeEventListener("resize", resize);
  }, []);

  function handleFlowScroll() {
    const list = scrollRef.current;
    if (!list) return;
    nearBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  }

  function appendMessage(m: ChatMessage) {
    setMessages((prev) => [...prev, m]);
  }

  function appendToMessage(id: string, chunk: string) {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: m.content + chunk } : m)));
  }

  function errorForStatus(res: Response, fallback: string): string {
    if (res.status === 401) return copy.unauthorized;
    if (res.status === 404) return copy.notFound;
    if (res.status === 409) return copy.notInProgress;
    if (res.status === 502) return copy.llmFailed;
    return fallback;
  }

  /** 把面试官流式响应逐 chunk 写入一条黑墨气泡（打字机效果） */
  async function streamIntoBubble(
    res: Response,
    meta: { questionIdx: number | null; isFollowupQuestion: boolean },
  ): Promise<boolean> {
    const id = nextLocalId();
    appendMessage({
      id,
      role: "interviewer",
      content: "",
      questionIdx: meta.questionIdx,
      isFollowupQuestion: meta.isFollowupQuestion,
    });
    const reader = res.body?.getReader();
    if (!reader) {
      appendToMessage(id, COPY.interview.streamInterrupted);
      setError(copy.streamBroken);
      return false;
    }
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        appendToMessage(id, decoder.decode(value, { stream: true }));
      }
      appendToMessage(id, decoder.decode());
      return true;
    } catch {
      // 流式断流（I2）：保留已收到的部分并补截断标记（与刷新还原的落盘卷面一致），
      // 提示刷新可恢复
      appendToMessage(id, COPY.interview.streamInterrupted);
      setError(copy.streamBroken);
      return false;
    }
  }

  async function startInterview() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/interview/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interviewId }),
      });
      if (!res.ok) {
        setError(errorForStatus(res, copy.startFailed));
        return;
      }
      const contentType = res.headers.get("Content-Type") ?? "";
      if (contentType.includes("application/json")) {
        // 幂等分支：返回已有第一条面试官消息（中断恢复）
        const payload = (await res.json()) as { firstMessage?: string | null };
        const text = payload.firstMessage?.trim();
        if (text) {
          appendMessage({
            id: nextLocalId(),
            role: "interviewer",
            content: text,
            questionIdx: 0,
            isFollowupQuestion: false,
          });
        }
        // 服务端已把面试置为 in_progress（含恢复场景），客户端同步，
        // 否则 real 模式的接续 effect（要求 status === "in_progress"）永不触发
        setStatus("in_progress");
        return;
      }
      await streamIntoBubble(res, { questionIdx: 0, isFollowupQuestion: false });
      // 同上：开场成功即同步 in_progress；real 模式下首题由 start 现场生成但客户端
      // 题表仍为空，status 就位后接续 effect 经 next-question 的 duplicate 分支补全题表
      setStatus("in_progress");
    } catch {
      setError(copy.startFailed);
    } finally {
      setBusy(false);
    }
  }

  /** 真实面试：现场生成下一题并流式提问。409 = 已终结（拉状态收口）或竞态兜底。 */
  async function fetchNextQuestion() {
    setPendingGeneration(true);
    setNextError(null);
    try {
      const res = await fetch(`/api/interview/${interviewId}/next-question`, { method: "POST" });
      if (res.status === 409) {
        const statusRes = await fetch(`/api/interview/${interviewId}/status`);
        if (statusRes.ok) {
          const s = (await statusRes.json()) as { status: InterviewStatus };
          if (s.status === "completed") {
            setStatus("completed");
            router.replace(`/report/${interviewId}`);
            return;
          }
        }
        setNextError(COPY.realMode.nextFailed);
        return;
      }
      if (!res.ok) {
        setNextError(COPY.realMode.nextFailed);
        return;
      }
      const contentType = res.headers.get("Content-Type") ?? "";
      const metaRaw = res.headers.get("X-Question-Meta");
      // 注意：不能用 `as typeof parsedMeta` 自引用——let 在赋值点已被收窄为 null，
      // typeof 查询随之解析为 null，下游全部塌缩成 never
      let parsedMeta: { idx: number; skillTag: string; content: string } | null = null;
      try {
        parsedMeta = metaRaw
          ? (JSON.parse(decodeURIComponent(metaRaw)) as {
              idx: number;
              skillTag: string;
              content: string;
            })
          : null;
      } catch {
        parsedMeta = null;
      }
      if (!parsedMeta) {
        setNextError(COPY.realMode.nextFailed);
        return;
      }
      const meta = parsedMeta;
      if (contentType.includes("application/json")) {
        // duplicate 兜底：题已存在（竞态/重试），补全列表即可，流已在库
        setQuestionList((prev) =>
          prev.length > meta.idx ? prev : [...prev, { content: meta.content, skillTag: meta.skillTag }],
        );
        setCurrentIndex(meta.idx);
        return;
      }
      setQuestionList((prev) =>
        prev.length > meta.idx ? prev : [...prev, { content: meta.content, skillTag: meta.skillTag }],
      );
      setCurrentIndex(meta.idx);
      await streamIntoBubble(res, { questionIdx: meta.idx, isFollowupQuestion: false });
    } catch {
      setNextError(COPY.realMode.nextFailed);
    } finally {
      setPendingGeneration(false);
    }
  }

  // 挂载时：ready 自动开场；in_progress 且无历史消息（中断恢复）同样调 start（幂等）。
  // 定时器把首次 setState 移出 effect 主体（react-hooks/set-state-in-effect），
  // startedRef 兜住 StrictMode 双挂载导致的重复开场。
  useEffect(() => {
    const s = props.initialStatus;
    if (s !== "ready" && !(s === "in_progress" && props.initialMessages.length === 0)) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (startedRef.current) return;
      startedRef.current = true;
      void startInterview();
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 真实面试自动接续：currentIndex 指向尚未生成的题即触发现场出题。
  // nextStartedRef 兜住触发期间（题未入列前）依赖变化导致的重复发起。
  // 开场 effect 用 setTimeout 移出首次 setState，而这里经 fetchNextQuestion（async 函数）
  // 间接调用 setState：规则语义上等价于事件处理器路径的异步回调，无需定时器。
  const nextStartedRef = useRef(false);
  useEffect(() => {
    if (!shouldGenerate) return;
    if (nextStartedRef.current) return;
    nextStartedRef.current = true;
    void fetchNextQuestion().finally(() => {
      nextStartedRef.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldGenerate, props.mode, status, currentIndex, questionList.length]);

  async function submitAnswer(skip = false) {
    const text = skip && closing ? "暂时没有。" : draft.trim();
    if (!text || inputDisabled || voice.state !== "idle" || voice.starting) return;
    const answeredIdx = safeIndex;
    const optimisticId = nextLocalId();
    setError(null);
    setBusy(true);
    setDraft("");
    appendMessage({
      id: optimisticId,
      role: "candidate",
      content: text,
      questionIdx: closing ? null : answeredIdx,
      isFollowupQuestion: false,
    });
    // 评估在服务端先行（约 5-10s）：流式气泡出现前以「考官思忖中」补上空窗，免得像卡死；
    // 提交即视为要跟最新卷面（哪怕此前在上滑回读）
    nearBottomRef.current = true;
    setThinking(true);

    let res: Response;
    try {
      res = await fetch("/api/interview/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interviewId, answer: text, closing }),
      });
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setDraft(text);
      setThinking(false);
      setError(copy.answerFailed);
      setBusy(false);
      return;
    }
    if (!res.ok) {
      // 作答未被接受：回滚乐观气泡
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setDraft(text);
      setThinking(false);
      setError(errorForStatus(res, copy.answerFailed));
      setBusy(false);
      return;
    }

    // 自定义头：编排结果 + 批改分（评估在流式前完成，响应头即时可得）
    const action = res.headers.get("X-Interview-Action") ?? "";
    const scores = parseScoresHeader(res.headers.get("X-Interview-Scores"));

    setThinking(false);
    if (res.status !== 204) {
      await streamIntoBubble(res, {
        questionIdx: closing || action === "invite" ? null : answeredIdx,
        isFollowupQuestion: action === "followup",
      });
    }
    if (action === "followup") {
      setFollowupIdxs((prev) => (prev.includes(answeredIdx) ? prev : [...prev, answeredIdx]));
    }

    // 流结束后拉取编排状态：判断跳报告页 / 刷新进度
    let nextStatus: InterviewStatus | null = null;
    let nextIndex: number | null = null;
    try {
      const statusRes = await fetch(`/api/interview/${interviewId}/status`);
      if (statusRes.ok) {
        const s = (await statusRes.json()) as {
          status: InterviewStatus;
          currentIndex: number;
        };
        nextStatus = s.status;
        nextIndex = s.currentIndex;
      }
    } catch {
      // 进度刷新失败时以本地为准，不打断作答流
    }

    if (scores && (action === "next_question" || action === "finish")) {
      setStamps((prev) => ({ ...prev, [answeredIdx]: scores }));
    }

    if (nextStatus === "completed" || action === "finish") {
      setStatus("completed");
      setBusy(false);

      if (!closing) router.replace(`/report/${interviewId}`);
      return;
    }
    if (nextIndex !== null) setCurrentIndex(nextIndex);
    else if (action === "next_question") setCurrentIndex(answeredIdx + 1);
    setBusy(false);
  }

  async function abandon() {
    if (busy || ended) return;
    setAbandonConfirmOpen(false);
    setBusy(true);
    try {
      const res = await fetch(`/api/interview/${interviewId}/abandon`, { method: "POST" });
      if (!res.ok) throw new Error();
      router.replace("/dashboard");
    } catch {
      setBusy(false);
      setError("放弃面试失败，请重试。");
    }
  }
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter 发送 / Shift+Enter 换行；中文输入法选词回车不发送
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submitAnswer();
    }
  }

  function renderFlow(): ReactNode[] {
    const items: ReactNode[] = [];
    function addQuestion(idx: number, hasOpening: boolean) {
      items.push(
        <li
          id={`question-${idx}`}
          tabIndex={-1}
          key={`question-${idx}`}
          className="flex items-center gap-3 pt-2 text-sm font-semibold text-ink-blue"
        >
          <h2 className="text-xs text-pencil">
            {copy.questionLabelPrefix} {idx + 1} {copy.questionLabelSuffix}
          </h2>
          <span aria-hidden className="h-px flex-1 bg-ink/15" />
        </li>,
      );
      const question = questionList[idx];
      if (!hasOpening && question) {
        items.push(
          <ChatBubble
            key={`prompt-${idx}`}
            message={{
              id: `prompt-${idx}`,
              role: "interviewer",
              content: question.content,
              questionIdx: idx,
              isFollowupQuestion: false,
            }}
          />,
        );
      }
    }

    const flow = props.mode === "practice" ? practiceFlow(messages, currentIndex) : messages;
    flow.forEach((m, i) => {
      if (m.questionIdx !== null && m.questionIdx !== flow[i - 1]?.questionIdx) {
        addQuestion(m.questionIdx, m.role === "interviewer" && !m.isFollowupQuestion);
      }
      items.push(<ChatBubble key={m.id} message={m} />);
      const next = flow[i + 1];
      const lastOfGroup = !next || next.questionIdx !== m.questionIdx;
      const idx = m.questionIdx;
      if (lastOfGroup && idx !== null) {
        const stamp = stamps[idx];

        const revealed = isCompleted || isAbandoned || idx < currentIndex;
        if (props.mode === "practice" && stamp && revealed) {
          items.push(<Feedback key={`stamp-${idx}`} data={stamp} id={questionList[idx]?.id} />);
        }
      }
    });
    if (currentQuestion && !flow.some((m) => m.questionIdx === safeIndex)) {
      addQuestion(safeIndex, false);
    }
    return items;
  }

  return (
    <main
      ref={workspaceRef}
      className="flex h-[var(--workspace-height,100dvh)] flex-col overflow-hidden"
    >
      <header className="flex shrink-0 items-center gap-1 px-2 py-2 sm:gap-4 sm:px-7 sm:py-4">
        <Link href="/interview/new" aria-label="返回工作台" title="返回工作台" className="choice">
          <ArrowLeft size={19} />
        </Link>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{props.position}</h1>
        <button className="choice shrink-0" onClick={() => setProgressOpen(true)} aria-label="面试进度">
          <ListChecks size={18} />
          {closing ? "候选人反问" : `${safeIndex + 1} / ${targetCount}`}
        </button>
        {!ended && (
          <Button
            variant="ghost"
            className="px-2 text-pencil hover:text-ink-red"
            disabled={busy || pendingGeneration}
            onClick={() => setAbandonConfirmOpen(true)}
          >
            放弃面试
          </Button>
        )}
      </header>
      <div className="h-0.5 shrink-0 bg-ink/5">
        <div
          className="h-full bg-ink-blue transition-all"
          style={{ width: isCompleted || closing ? "100%" : (safeIndex / targetCount) * 100 + "%" }}
        />
      </div>
      {progressOpen && (
        <Sheet drawer title="面试进度" onClose={() => setProgressOpen(false)}>
          <h2 className="font-semibold">{props.position}</h2>
          <p className="my-3 text-sm text-pencil">
            {props.mode === "real"
              ? "真实面试 · " +
                ({ easy: "简单", hard: "困难", medium: "中等" }[props.difficulty] || "中等")
              : "专项练习"}{" "}
            · {closing ? "候选人反问" : currentQuestion?.skillTag}
          </p>
          <QuestionProgress
            currentIndex={safeIndex}
            questionCount={targetCount}
            followupIdxs={followupIdxs}
            frozen={ended}
            allDone={isCompleted || closing}
            questions={questionList}
            onLocate={(idx) => {
              setProgressOpen(false);
              requestAnimationFrame(() => {
                const node = document.getElementById("question-" + idx);
                node?.focus({ preventScroll: true });
                node?.scrollIntoView({ block: "start" });
              });
            }}
          />
          <p className="mt-6 text-xs text-pencil">会话编号 {interviewId.slice(0, 8)}</p>
        </Sheet>
      )}
      {isAbandoned && <p className="p-4 text-center">{copy.abandonedHint}</p>}
      <ol
        ref={scrollRef}
        onScroll={handleFlowScroll}
        aria-label={copy.answerLabel}
        tabIndex={0}
        className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-3 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-blue sm:px-6 lg:px-[max(1.5rem,calc((100%_-_47rem)/2))]"
      >
        {renderFlow()}
        {/* 思忖行：填补「提交作答 → 评估完成 → 考官开口」的空窗（呼吸动画，铅笔灰=考官动作） */}
        {thinking && (
          <li aria-live="polite" className="flex justify-center py-4">
            <p className="animate-pulse text-sm text-pencil">{copy.thinkingLabel}</p>
          </li>
        )}
        {/* pendingGeneration 覆盖整个生成+流式过程；但题干一经入列（打字机开播）即撤下
                加载行，避免「考官翻阅你的档案……」与流式题干同屏——输入仍禁用到流结束 */}
        {pendingGeneration && !questionList[safeIndex] && (
          <li className="flex justify-center py-4">
            <p className="animate-pulse text-sm text-pencil">{COPY.realMode.loadingNext}</p>
          </li>
        )}
        {nextError && (
          <li className="flex justify-center py-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg border-ink/25 text-ink/60 hover:text-ink"
              onClick={() => void fetchNextQuestion()}
            >
              {COPY.realMode.retry}
            </Button>
          </li>
        )}
        {isCompleted && (
          <li className="flex justify-center pt-4">
            <div className="panel px-10 py-6 text-center">
              <p className="text-xl font-semibold">{copy.gradingDoneTitle}</p>
              <p className="mt-2 text-sm leading-6 text-ink/60">{copy.gradingDoneHint}</p>
              <Button
                type="button"
                className="mt-4 rounded-lg"
                onClick={() => router.push(`/report/${interviewId}`)}
              >
                {copy.viewReport}
              </Button>
            </div>
          </li>
        )}
      </ol>

      {!ended && (
        <div className="shrink-0 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-3">
          <div className="composer mx-auto mb-3 max-w-[49rem]">
            {error && <ErrorAnnotation text={error} />}
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={closing ? "想了解这个岗位的哪些方面？" : copy.answerPlaceholder}
              aria-label={closing ? "候选人反问" : copy.answerLabel}
              disabled={inputDisabled}
              rows={2}
              className="min-h-12 max-h-[25dvh] resize-none border-0 p-1 leading-6 focus-visible:ring-0"
            />
            <div className="mt-2 flex flex-wrap items-center justify-end gap-2 sm:justify-between">
              {closing ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={inputDisabled || voice.state !== "idle" || voice.starting}
                  onClick={() => void submitAnswer(true)}
                >
                  没有问题，结束面试
                </Button>
              ) : (
                <p className="hidden text-xs text-pencil md:block">{copy.shortcutHint}</p>
              )}
              <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
                {voiceMounted && voice.supportsVoice && (
                  <VoiceInputButton
                    state={voice.state}
                    elapsedSeconds={voice.elapsedSeconds}
                    meter={voice.meter}
                    starting={voice.starting}
                    disabled={inputDisabled}
                    onToggle={voice.toggle}
                    onCancel={voice.cancel}
                  />
                )}
                <Button
                  type="button"
                  className="size-10 rounded-full p-0"
                  aria-label={copy.sendButton}
                  disabled={inputDisabled || !draft.trim() || voice.state !== "idle" || voice.starting}
                  onClick={() => void submitAnswer()}
                >
                  <ArrowUp className="size-5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={abandonConfirmOpen}
        onOpenChange={setAbandonConfirmOpen}
        title={copy.abandonTitle}
        description={copy.abandonConfirm}
        confirmLabel={copy.abandonButton}
        destructive
        onConfirm={abandon}
      />
    </main>
  );
}
