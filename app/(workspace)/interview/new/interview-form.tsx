"use client";

import { useEffect, useState } from "react";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { COPY } from "@/lib/copy";
import { AddResume } from "@/components/add-resume";
import { Sheet } from "@/components/ui/sheet";
import {
  ArrowUp,
  Paperclip,
  SlidersHorizontal,
  Plus,
  LoaderCircle,
  MessagesSquare,
  Target,
} from "lucide-react";
import { clampQuestionCount } from "@/lib/interview/count";
import { resumeDigest, resumeProfilePreview } from "@/lib/resume/profile-preview";

type ResumeRow = {
  id: string;
  created_at: string;
  structured_json: unknown;
  raw_text: string | null;
  name: string | null;
};
type InterviewType = "skill" | "project" | "behavioral" | "mixed";
const TYPE_OPTIONS: { value: InterviewType; label: string }[] = [
  { value: "skill", label: COPY.interviewNew.typeSkill },
  { value: "project", label: COPY.interviewNew.typeProject },
  { value: "behavioral", label: COPY.interviewNew.typeBehavioral },
  { value: "mixed", label: COPY.interviewNew.typeMixed },
];

const TARGET_OPTIONS = [10, 15, 20] as const;
const DIFFICULTY_OPTIONS = [
  { value: "easy" as const, label: COPY.interviewNew.diffEasy, desc: COPY.interviewNew.diffEasyDesc },
  {
    value: "medium" as const,
    label: COPY.interviewNew.diffMedium,
    desc: COPY.interviewNew.diffMediumDesc,
  },
  { value: "hard" as const, label: COPY.interviewNew.diffHard, desc: COPY.interviewNew.diffHardDesc },
];
type Previous = {
  resume_id: string;
  position: string;
  jd_text: string | null;
  mode: "practice" | "real";
  question_count: number;
  interview_type: InterviewType;
  target_questions: number;
  difficulty: "easy" | "medium" | "hard";
};
export function InterviewForm({
  notice,
  previous,
  selected,
}: {
  notice: React.ReactNode;
  previous: Previous | null;
  selected?: string;
}) {
  const [panel, setPanel] = useState<"resume" | "config" | "add" | null>(null);
  const [created, setCreated] = useState(false);
  const router = useRouter();
  const supabase = createSupabaseBrowserClient();
  const [resumes, setResumes] = useState<ResumeRow[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string>();
  const [chosen, setResumeId] = useState<string | null>(previous?.resume_id ?? selected ?? null);
  const [position, setPosition] = useState(previous?.position ?? "");
  const [jdText, setJdText] = useState(previous?.jd_text ?? "");
  const [interviewType, setInterviewType] = useState<InterviewType>(previous?.interview_type ?? "mixed");
  const [count, setCount] = useState(
    clampQuestionCount(previous?.mode === "practice" ? previous.question_count : null),
  );
  const [mode, setMode] = useState<"practice" | "real">(previous?.mode ?? "practice");
  const [targetQuestions, setTargetQuestions] = useState<number>(previous?.target_questions ?? 10);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">(
    previous?.difficulty ?? "medium",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error: fetchError } = await supabase
        .from("resumes")
        .select("id, created_at, structured_json, raw_text, name")
        .order("created_at", { ascending: false });
      if (cancelled) return;
      if (fetchError) {
        setListError(COPY.interviewNew.loadFailed);
        return;
      }
      setListError(null);
      setResumes((data ?? []) as ResumeRow[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, addedId]);

  const active = chosen
    ? resumes?.find((row) => row.id === chosen)
    : resumes?.length === 1
      ? resumes[0]
      : null;
  const resumeId = active?.id;
  async function create() {
    if (submitting) return;
    if (!resumeId) {
      setError(COPY.interviewNew.noResume);
      return;
    }
    if (!position.trim()) {
      setError(COPY.interviewNew.noPosition);
      return;
    }
    setError(null);
    setSubmitting(true);
    let succeeded = false;
    try {
      const res = await fetch("/api/interview/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeId,
          position: position.trim(),
          jdText: jdText.trim() || undefined,
          interviewType,
          questionCount: count,
          mode,
          ...(mode === "real" ? { targetQuestions, difficulty } : {}),
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        interviewId?: string;
        error?: string;
      } | null;
      if (res.ok && payload?.interviewId) {
        succeeded = true;
        setCreated(true);
        router.push(`/interview/${payload.interviewId}`);
        return;
      }
      if (res.status === 401) {
        setError(COPY.interviewNew.unauthorized);
      } else if (res.status === 502 && payload?.error) {
        setError(payload.error);
      } else {
        setError(COPY.interviewNew.createFailed);
      }
    } catch {
      setError(COPY.interviewNew.createFailed);
    } finally {
      if (!succeeded) {
        setSubmitting(false);
      }
    }
  }

  const practice = mode === "practice";
  const summary = practice
    ? TYPE_OPTIONS.find((t) => t.value === interviewType)?.label + "题型 · " + count + " 题"
    : DIFFICULTY_OPTIONS.find((d) => d.value === difficulty)?.label + " · " + targetQuestions + " 题";
  const title = (row: ResumeRow) =>
    row.name || "简历 · " + new Date(row.created_at).toLocaleDateString("zh-CN");
  return (
    <main className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-[790px] flex-col justify-center px-4 py-10 sm:px-8 md:min-h-svh md:pb-[14vh]">
      {submitting ? (
        <div role="status" className="appear text-center">
          <LoaderCircle className="mx-auto mb-5 animate-spin text-ink-blue" size={32} />
          {created ? "正在进入面试…" : practice ? "正在分析简历与岗位，准备面试题…" : "正在创建面试…"}
        </div>
      ) : (
        <>
          <h1 className="mb-9 flex items-center justify-center gap-3 text-[clamp(1.4rem,3vw,2rem)] font-semibold tracking-tight">
            <span className="mirror-mark text-[1.25em]" />
            今天想练习什么岗位？
          </h1>
          <div className="composer sm:p-5">
            <input
              aria-label="目标岗位"
              className="w-full px-2 py-1 text-lg font-medium outline-none placeholder:text-pencil"
              placeholder="输入目标岗位，如 Java 后端开发"
              value={position}
              onChange={(e) => setPosition(e.target.value)}
            />
            <textarea
              aria-label="职位描述"
              className="mt-2 min-h-20 w-full resize-none px-2 text-base leading-7 outline-none placeholder:text-pencil sm:text-[15px]"
              placeholder="粘贴职位描述（可选）"
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
            />
            <div className="mt-3 flex items-center gap-1.5">
              <button className="choice min-w-0 bg-paper text-ink" onClick={() => setPanel("resume")}>
                <Paperclip size={17} className="shrink-0" />
                <span className="truncate">{active ? title(active) : "选择简历"}</span>
              </button>
              <button
                className="choice shrink-0"
                aria-label="面试配置"
                onClick={() => setPanel("config")}
              >
                <SlidersHorizontal size={17} />
                <span className="hidden sm:inline">配置</span>
              </button>
              <button
                aria-label="开始面试"
                title="开始面试"
                className="ml-auto grid size-11 shrink-0 place-items-center rounded-full bg-ink-blue text-white hover:bg-ink-blue/85"
                onClick={create}
              >
                <ArrowUp />
              </button>
            </div>
          </div>
          {(error || listError) && (
            <p role="alert" className="mt-3 text-center text-sm text-ink-red">
              {error || listError}
            </p>
          )}
          <div className="mt-6 flex justify-center gap-2">
            <button className="choice" aria-pressed={practice} onClick={() => setMode("practice")}>
              <Target size={17} />
              专项练习
            </button>
            <button className="choice" aria-pressed={!practice} onClick={() => setMode("real")}>
              <MessagesSquare size={17} />
              真实面试
            </button>
          </div>
          <button
            className="mt-3 self-center text-sm text-pencil hover:text-ink-blue"
            onClick={() => setPanel("config")}
          >
            {summary}
          </button>
          {notice}
        </>
      )}
      {panel === "resume" && (
        <Sheet title="选择简历" onClose={() => setPanel(null)}>
          {listError || (resumes?.length === 0 && "还没有简历，请先添加一份。")}
          {resumes?.map((row) => (
            <button
              key={row.id}
              className="mb-2 block w-full rounded-xl p-3 text-left hover:bg-paper aria-pressed:bg-ink-blue/5"
              aria-pressed={row.id === resumeId}
              onClick={() => {
                setResumeId(row.id);
                setPanel(null);
                setError(null);
              }}
            >
              <strong>{title(row)}</strong>
              <p className="my-1 text-xs text-pencil">
                {new Date(row.created_at).toLocaleDateString("zh-CN")}
              </p>
              <p className="line-clamp-2 text-sm text-pencil">
                {resumeProfilePreview(row.structured_json)?.skills.join(" · ") || resumeDigest(row)}
              </p>
            </button>
          ))}
          <Button variant="outline" className="mt-4 w-full" onClick={() => setPanel("add")}>
            <Plus />
            添加简历
          </Button>
        </Sheet>
      )}
      {panel === "add" && (
        <Sheet title="添加简历" onClose={() => setPanel("resume")}>
          <AddResume
            onCreated={(id) => {
              setAddedId(id);
              setResumeId(id);
              setPanel(null);
              setError(null);
            }}
          />
        </Sheet>
      )}
      {panel === "config" && (
        <Sheet title="面试配置" onClose={() => setPanel(null)}>
          <p className="mb-5 text-sm text-pencil">
            {practice
              ? "专项练习 · 按选定的题型和题量一次生成题目"
              : "真实面试 · 根据回答逐题提问，可能提前结束"}
          </p>
          <h3 className="mb-2 text-sm font-semibold">{practice ? "题型" : "难度"}</h3>
          <div className="flex flex-wrap">
            {practice
              ? TYPE_OPTIONS.map((t) => (
                  <button
                    className="choice"
                    key={t.value}
                    aria-pressed={interviewType === t.value}
                    onClick={() => setInterviewType(t.value)}
                  >
                    {t.label}
                  </button>
                ))
              : DIFFICULTY_OPTIONS.map((d) => (
                  <button
                    className="choice"
                    key={d.value}
                    aria-pressed={difficulty === d.value}
                    onClick={() => setDifficulty(d.value)}
                  >
                    {d.label}
                  </button>
                ))}
          </div>
          {!practice && (
            <p className="mt-2 text-sm text-pencil">
              {DIFFICULTY_OPTIONS.find((d) => d.value === difficulty)?.desc}
            </p>
          )}
          <h3 className="mt-6 mb-2 text-sm font-semibold">题量</h3>
          <div className="flex flex-wrap">
            {(practice ? [3, 4, 5, 6, 7, 8, 9, 10] : TARGET_OPTIONS).map((n) => (
              <button
                className="choice"
                key={n}
                aria-pressed={(practice ? count : targetQuestions) === n}
                onClick={() => (practice ? setCount(n) : setTargetQuestions(n))}
              >
                {n} 题
              </button>
            ))}
          </div>
          <Button className="mt-6 w-full" onClick={() => setPanel(null)}>
            完成
          </Button>
        </Sheet>
      )}
    </main>
  );
}
