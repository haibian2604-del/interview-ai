"use client";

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
import { BackButton } from "@/components/back-button";
import { QuestionProgress } from "@/components/interview/question-progress";
import { MarkdownContent } from "@/components/interview/markdown-content";
import { CandidateAvatar, ExaminerAvatar } from "@/components/interview/role-avatar";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { VoiceInputButton } from "@/components/voice/voice-input-button";
import { useVoiceRecorder } from "@/lib/voice/use-voice-recorder";
import { COPY } from "@/lib/copy";
import type { ChatMessage, StampData } from "@/lib/interview/mappers";

const DIMENSION_KEYS = ["relevance", "depth", "structure", "communication"] as const;
type DimensionKey = (typeof DIMENSION_KEYS)[number];

type InterviewStatus =
  | "draft"
  | "generating"
  | "ready"
  | "in_progress"
  | "completed"
  | "abandoned";

export type ChatStreamProps = {
  interviewId: string;
  position: string;
  initialStatus: InterviewStatus;
  initialCurrentIndex: number;
  initialMessages: ChatMessage[];
  questions: { content: string; skillTag: string }[];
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
  if (!scores || typeof starCompleteness !== "number") return null;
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
      <li className="min-w-0 max-w-[52rem] rounded-xl border border-slate-200 bg-white px-4 py-3 [overflow-wrap:anywhere] [&_pre]:whitespace-pre [&_table]:block [&_table]:overflow-x-auto">
        <p className="flex items-center gap-2 font-mono text-xs tracking-widest text-pencil">
          <ExaminerAvatar className="size-4 shrink-0" />
          {copy.examinerLabel}
          {message.isFollowupQuestion && (
            <span className="border border-ink/50 px-1.5 py-0.5 text-[10px] tracking-[0.2em] text-ink/70">
              {copy.followupTag}
            </span>
          )}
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
      <div className="min-w-0 max-w-[min(92%,44rem)] rounded-xl bg-blue-50 px-4 py-3 [overflow-wrap:anywhere] [&_pre]:whitespace-pre">
        <p className="flex items-center justify-end gap-2 font-mono text-xs tracking-widest text-ink-blue/70">
          <CandidateAvatar className="size-4 shrink-0" />
          {copy.candidateLabel}
        </p>
        {/^ {0,3}```/m.test(message.content) ? (
          <div className="mt-1.5 [&_table]:block [&_table]:overflow-x-auto">
            <MarkdownContent content={message.content} />
          </div>
        ) : (
          <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-7 text-ink-blue">
            {message.content}
          </p>
        )}
      </div>
    </li>
  );
}

/** 分数框：红批改印章（复写纸分数框，双线框 + 微倾），四维分 + STAR 完整度 */
function ScoreStamp({ data, animate }: { data: StampData; animate: boolean }) {
  const copy = COPY.interview;
  return (
    // 倾角统一放外层：动画终帧 rotate(-2deg) 与静态 -rotate-2 同值，现场与刷新还原同形
    <li className={animate ? "mirror-stamp-in -rotate-2" : "-rotate-2"}>
      <div className="inline-block border-2 border-ink-red px-1.5 py-1.5 text-ink-red">
        <div className="border border-ink-red/50 px-3 py-2.5">
          <p className="font-mono text-[10px] tracking-[0.35em]">{copy.stampLabel}</p>
          <dl className="mt-2 grid grid-cols-4 gap-x-4 gap-y-1">
            {DIMENSION_KEYS.map((key) => (
              <div key={key}>
                <dt className="text-[10px] text-ink-red/80">{copy.dimensions[key]}</dt>
                <dd className="font-mono text-sm tabular-nums">
                  {data.scores[key].toFixed(2)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 border-t border-ink-red/40 pt-1.5 font-mono text-[10px] tabular-nums">
            {copy.stampStarLabel} {data.starCompleteness.toFixed(2)}
          </p>
        </div>
      </div>
    </li>
  );
}

// 水合门控：supportsVoice 依赖浏览器 API，SSR 为 false、水合后为 true，直接渲染会
// hydration mismatch。useSyncExternalStore 让服务端与水合首帧一致地返回 false，
// 水合完成后自然翻转为 true，免 effect 免定时器。
const subscribeNever = () => () => {};
const getMounted = () => true;
const getServerMounted = () => false;

// 生成下一题/思忖等待的呼吸动画（mirror-breathe）已收敛至 globals.css 权威定义

const desktopQuery = "(min-width: 64rem)";
const isDesktop = () => window.matchMedia(desktopQuery).matches;
function subscribeDesktop(onChange: () => void) {
  const query = window.matchMedia(desktopQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function ChatStream(props: ChatStreamProps) {
  const copy = COPY.interview;
  const router = useRouter();
  const { interviewId } = props;

  const [status, setStatus] = useState<InterviewStatus>(props.initialStatus);
  const [messages, setMessages] = useState<ChatMessage[]>(props.initialMessages);
  const [stamps, setStamps] = useState<Record<number, StampData>>(props.initialStamps);
  const [liveStampIdxs, setLiveStampIdxs] = useState<number[]>([]);
  const [followupIdxs, setFollowupIdxs] = useState<number[]>(props.initialFollowupIdxs);
  const [currentIndex, setCurrentIndex] = useState(props.initialCurrentIndex);
  // 真实面试下题目现场渐进而来：questions 从只读 prop 变为可追加的本地 state
  const [questionList, setQuestionList] = useState(props.questions);
  const [draft, setDraft] = useState("");
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop, getServerMounted);
  const [progressOverride, setProgressOverride] = useState<boolean | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const progressOpen = progressOverride ?? desktop;
  const workspaceRef = useRef<HTMLElement>(null);
  const progressPanel = useRef<HTMLElement>(null);
  const progressToggle = useRef<HTMLButtonElement>(null);
  const detailsToggle = useRef<HTMLButtonElement>(null);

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
  const ended = isAbandoned || isCompleted;
  // 进行中的真实面试显示目标题量，结束后按实际出题数收口。
  const targetCount = props.mode === "real" && !isCompleted ? props.targetQuestions : questionList.length;
  // 派生信号：answer 已把 currentIndex 推进到「尚未生成的题」（>= 已生成题数），
  // 这正是「需要现场生成下一题」的确定性判定（live 接续与刷新恢复共用）
  const shouldGenerate =
    props.mode === "real" && status === "in_progress" && currentIndex >= questionList.length && !ended;
  const safeIndex = Math.min(currentIndex, Math.max(targetCount - 1, 0));
  const currentQuestion = questionList[safeIndex];
  const inputDisabled =
    busy || ended || status === "draft" || status === "generating" || pendingGeneration ||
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
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content: m.content + chunk } : m)),
    );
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
            window.setTimeout(() => router.push(`/report/${interviewId}`), 1600);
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
          ? (JSON.parse(decodeURIComponent(metaRaw)) as { idx: number; skillTag: string; content: string })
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
          prev.length > meta.idx
            ? prev
            : [...prev, { content: meta.content, skillTag: meta.skillTag }],
        );
        setCurrentIndex(meta.idx);
        return;
      }
      setQuestionList((prev) =>
        prev.length > meta.idx
          ? prev
          : [...prev, { content: meta.content, skillTag: meta.skillTag }],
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

  async function submitAnswer() {
    const text = draft.trim();
    if (!text || inputDisabled) return;
    const answeredIdx = safeIndex;
    const optimisticId = nextLocalId();
    setError(null);
    setBusy(true);
    setDraft("");
    appendMessage({
      id: optimisticId,
      role: "candidate",
      content: text,
      questionIdx: answeredIdx,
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
        body: JSON.stringify({ interviewId, answer: text }),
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

    // 考官气泡即将落卷，撤下思忖行
    setThinking(false);
    await streamIntoBubble(res, {
      questionIdx: answeredIdx,
      isFollowupQuestion: action === "followup",
    });
    if (action === "followup") {
      setFollowupIdxs((prev) =>
        prev.includes(answeredIdx) ? prev : [...prev, answeredIdx],
      );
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

    // 盖章触发：X-Interview-Action 为 next_question / finish 时，上一题批改分盖章出现
    if (scores && (action === "next_question" || action === "finish")) {
      setStamps((prev) => ({ ...prev, [answeredIdx]: scores }));
      setLiveStampIdxs((prev) =>
        prev.includes(answeredIdx) ? prev : [...prev, answeredIdx],
      );
    }

    if (nextStatus === "completed") {
      setStatus("completed");
      setBusy(false);
      // 完成瞬间：合卷「阅卷完成」稍作停留后跳报告页（报告页由下一任务提供）
      window.setTimeout(() => router.push(`/report/${interviewId}`), 1600);
      return;
    }
    if (nextIndex !== null) setCurrentIndex(nextIndex);
    setBusy(false);
  }

  // 弃考异步化：先导航后落章——目录页即回，状态更新在后台完成（SPA 路由不中断在途 fetch）。
  // 失败静默进日志：面试仍留在目录为「进行中」，重进场可再弃
  function abandon() {
    if (busy || ended) return;
    setAbandonConfirmOpen(false);
    router.push("/dashboard");
    fetch(`/api/interview/${interviewId}/abandon`, { method: "POST" })
      .then((res) => {
        if (!res.ok) console.error(`[chat-stream] abandon failed: ${res.status}`);
      })
      .catch((e) => console.error("[chat-stream] abandon failed:", e));
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter 发送 / Shift+Enter 换行；中文输入法选词回车不发送
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submitAnswer();
    }
  }

  /** 作答流：逐题分组，题组末尾（转场话术之后）落下该题批改章 */
  function renderFlow(): ReactNode[] {
    const items: ReactNode[] = [];
    function addQuestion(idx: number, hasOpening: boolean) {
      items.push(
        <li key={`question-${idx}`} className="flex items-center gap-3 pt-2 text-sm font-semibold text-ink-blue">
          <h2 className="rounded-md bg-blue-100 px-2.5 py-1">
            {copy.questionLabelPrefix} {idx + 1} {copy.questionLabelSuffix}
          </h2>
          <span aria-hidden className="h-px flex-1 bg-slate-200" />
        </li>,
      );
      const question = questionList[idx];
      if (!hasOpening && question) {
        items.push(<ChatBubble key={`prompt-${idx}`} message={{
          id: `prompt-${idx}`,
          role: "interviewer",
          content: question.content,
          questionIdx: idx,
          isFollowupQuestion: false,
        }} />);
      }
    }

    messages.forEach((m, i) => {
      if (m.questionIdx !== null && m.questionIdx !== messages[i - 1]?.questionIdx) {
        addQuestion(m.questionIdx, m.role === "interviewer" && !m.isFollowupQuestion);
      }
      items.push(<ChatBubble key={m.id} message={m} />);
      const next = messages[i + 1];
      const lastOfGroup = !next || next.questionIdx !== m.questionIdx;
      const idx = m.questionIdx;
      if (lastOfGroup && idx !== null) {
        const stamp = stamps[idx];
        // 只在题已答完（已推进到下一题 / 阅卷完成 / 缺考封存）时展示批改章
        const revealed = isCompleted || isAbandoned || idx < currentIndex;
        if (stamp && revealed) {
          items.push(
            <ScoreStamp
              key={`stamp-${idx}`}
              data={stamp}
              animate={liveStampIdxs.includes(idx)}
            />,
          );
        }
      }
    });
    if (currentQuestion && !messages.some((m) => m.questionIdx === safeIndex)) {
      addQuestion(safeIndex, false);
    }
    return items;
  }

  const abandonControl = (
    <Button
      type="button"
      variant="outline"
      className="ml-auto shrink-0 border-ink/25 text-ink/70 hover:text-ink"
      disabled={busy || ended}
      onClick={() => setAbandonConfirmOpen(true)}
    >
      {copy.abandonButton}
    </Button>
  );

  return (
    <main
      ref={workspaceRef}
      className="flex h-[var(--workspace-height,100dvh)] flex-col overflow-hidden bg-slate-50 text-ink"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || abandonConfirmOpen) return;
        const inProgress = progressToggle.current === event.target ||
          progressPanel.current?.contains(event.target as Node);
        if (progressOpen && (inProgress || (!desktop && !detailsOpen))) {
          setProgressOverride(false);
          progressToggle.current?.focus();
        } else if (detailsOpen) {
          setDetailsOpen(false);
          detailsToggle.current?.focus();
        }
      }}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-6 sm:py-3">
        <BackButton className="min-h-9" />
        <h1 className="min-w-0 flex-1 truncate font-heading text-base font-semibold sm:text-xl">
          {props.position}
        </h1>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            ref={progressToggle}
            type="button"
            variant="outline"
            aria-controls="interview-progress"
            aria-expanded={progressOpen}
            onClick={() => {
              setProgressOverride(!progressOpen);
              if (!desktop) setDetailsOpen(false);
            }}
          >
            {copy.progressTitle} {targetCount > 0 && <span className="font-mono">{safeIndex + 1}/{targetCount}</span>}
          </Button>
          <Button
            ref={detailsToggle}
            type="button"
            variant="outline"
            aria-controls="interview-details"
            aria-expanded={detailsOpen}
            onClick={() => {
              setDetailsOpen(!detailsOpen);
              if (!desktop) setProgressOverride(false);
            }}
          >
            会话信息
          </Button>
          {abandonControl}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <aside
          ref={progressPanel}
          id="interview-progress"
          tabIndex={0}
          aria-label={copy.progressTitle}
          className={`${progressOpen ? "block" : progressOverride === null ? "hidden lg:block" : "hidden"} absolute inset-y-0 left-0 z-10 w-64 max-w-full overflow-auto border-r border-slate-200 bg-slate-50 p-4 shadow-lg lg:static lg:shrink-0 lg:shadow-none`}
        >
          <QuestionProgress
            currentIndex={safeIndex}
            questionCount={targetCount}
            followupIdxs={followupIdxs}
            frozen={ended}
            allDone={isCompleted}
          />
        </aside>

        <section aria-label="面试对话" inert={!desktop && (progressOpen || detailsOpen)} className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
          {isAbandoned && (
            <div className="mt-6 flex items-center gap-4 border border-ink/20 px-5 py-4">
              {/* 灰章文字用 ink-stamp（D3）：pencil 对比度不足 4.5:1，加深一档 */}
              <span className="-rotate-3 border-2 border-ink-stamp px-3 py-1 font-heading text-lg font-semibold tracking-[0.3em] text-ink-stamp">
                {copy.abandonedStamp}
              </span>
              <p className="text-sm leading-6 text-ink/60">{copy.abandonedHint}</p>
            </div>
          )}

          {/* 作答流：考官黑墨 / 候选人蓝墨 / 批改红章 */}
          <ol
            ref={scrollRef}
            onScroll={handleFlowScroll}
            aria-label={copy.answerLabel}
            tabIndex={0}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 sm:px-6 xl:px-[max(1.5rem,calc((100%-52rem)/2))]"
          >
            {renderFlow()}
            {/* 思忖行：填补「提交作答 → 评估完成 → 考官开口」的空窗（呼吸动画，铅笔灰=考官动作） */}
            {thinking && (
              <li aria-live="polite" className="flex justify-center py-4">
                <p className="mirror-breathe font-mono text-xs tracking-[0.35em] text-pencil">
                  {copy.thinkingLabel}
                </p>
              </li>
            )}
            {/* pendingGeneration 覆盖整个生成+流式过程；但题干一经入列（打字机开播）即撤下
                加载行，避免「考官翻阅你的档案……」与流式题干同屏——输入仍禁用到流结束 */}
            {pendingGeneration && !questionList[safeIndex] && (
              <li className="flex justify-center py-4">
                <p className="mirror-breathe font-mono text-xs tracking-[0.35em] text-pencil">
                  {COPY.realMode.loadingNext}
                </p>
              </li>
            )}
            {nextError && (
              <li className="flex justify-center py-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-none border-ink/25 text-ink/60 hover:text-ink"
                  onClick={() => void fetchNextQuestion()}
                >
                  {COPY.realMode.retry}
                </Button>
              </li>
            )}
            {isCompleted && (
              <li className="flex justify-center pt-4">
                <div className="border border-ink px-10 py-6 text-center">
                  {/* stamp-in 只落标题行：整块含按钮被动画终帧钉斜会读作渲染事故 */}
                  <p className="mirror-stamp-in font-heading text-2xl font-semibold tracking-[0.3em]">
                    {copy.gradingDoneTitle}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-ink/60">{copy.gradingDoneHint}</p>
                  <Button
                    type="button"
                    className="mt-4 rounded-none"
                    onClick={() => router.push(`/report/${interviewId}`)}
                  >
                    {copy.viewReport}
                  </Button>
                </div>
              </li>
            )}
          </ol>

          {/* 底部大输入区：作答蓝焦点态 */}
          <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-3">
            <div className="mx-auto max-w-[52rem]">
              {error && <ErrorAnnotation text={error} />}
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={copy.answerPlaceholder}
                aria-label={copy.answerLabel}
                disabled={inputDisabled}
                rows={2}
                className="h-[clamp(3rem,calc(var(--workspace-height,100dvh)*0.12),7rem)] min-h-0 resize-none field-sizing-fixed border-slate-300 bg-white text-base leading-6 focus-visible:border-ink-blue focus-visible:ring-ink-blue/20"
              />
              <div className="mt-2 flex flex-wrap items-center justify-end gap-2 sm:justify-between">
                <p className="hidden text-xs text-slate-600 md:block">{copy.shortcutHint}</p>
                <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
                  {voiceMounted && voice.supportsVoice && (
                    <VoiceInputButton
                      state={voice.state}
                      elapsedSeconds={voice.elapsedSeconds}
                      starting={voice.starting}
                      disabled={inputDisabled}
                      onToggle={voice.toggle}
                      onCancel={voice.cancel}
                    />
                  )}
                  <Button
                    type="button"
                    className="rounded-none"
                    disabled={inputDisabled || !draft.trim()}
                    onClick={() => void submitAnswer()}
                  >
                    {copy.sendButton}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>
        <aside
          id="interview-details"
          tabIndex={0}
          aria-label="会话信息"
          hidden={!detailsOpen}
          className="absolute inset-y-0 right-0 z-10 w-64 max-w-full overflow-auto border-l border-slate-200 bg-slate-50 p-5 shadow-lg lg:static lg:shrink-0 lg:shadow-none"
        >
          <h2 className="font-heading font-semibold">会话信息</h2>
          <dl className="mt-5 space-y-4 text-sm [overflow-wrap:anywhere]">
            <div>
              <dt className="text-slate-600">面试模式</dt>
              <dd className="mt-1">{props.mode === "real" ? COPY.dashboard.modeReal : COPY.dashboard.modePractice}</dd>
            </div>
            {currentQuestion?.skillTag && (
              <div>
                <dt className="text-slate-600">{copy.skillTagLabel}</dt>
                <dd className="mt-1">{currentQuestion.skillTag}</dd>
              </div>
            )}
            <div>
              <dt className="text-slate-600">会话编号</dt>
              <dd className="mt-1 font-mono">{interviewId.slice(0, 8)}</dd>
            </div>
          </dl>
        </aside>
      </div>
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
