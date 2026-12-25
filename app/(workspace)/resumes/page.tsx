"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AddResume } from "@/components/add-resume";
import { Sheet } from "@/components/ui/sheet";
import Link from "next/link";
import { FileText, Plus, ArrowUpRight } from "lucide-react";

import { ErrorAnnotation } from "@/components/ui/error-annotation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { COPY } from "@/lib/copy";
import {
  isMarkdownResume,
  resumeDigest,
  resumeProfilePreview,
  resumeRawExcerpt,
  stripMarkdown,
} from "@/lib/resume/profile-preview";
import { MarkdownContent } from "@/components/interview/markdown-content";

type ResumeRow = {
  id: string;
  created_at: string;
  storage_path: string | null;
  structured_json: unknown;
  raw_text: string | null;
  name: string | null;
};

function ResumeCard({
  resume,

  onDeleted,
  onRenamed,
  onError,
}: {
  resume: ResumeRow;

  onDeleted: () => void;
  onRenamed: () => void;
  onError: () => void;
}) {
  const supabase = createSupabaseBrowserClient();
  const [expanded, setExpanded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 重命名：编辑态行内完成，空串 = 清除自命名回落档案编号
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  // 画像后台生成：liveProfile 为本次会话生成成功的覆盖值（props 里的 structured_json 要刷新页面才有）；
  // busy/failed 驱动「生成中 / 失败+重试」两个状态；generatingRef 挡住同卡片的重复请求
  const [liveProfile, setLiveProfile] = useState<unknown>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileFailed, setProfileFailed] = useState(false);
  const generatingRef = useRef(false);
  // 原文区形态：默认摘录，「查看全文」切换限高滚动框
  const [fullText, setFullText] = useState(false);
  // 画像层（叠加）：已生成展示摘要+考察点；未生成有生成中/失败态，原文区不受其影响
  const profile = resumeProfilePreview(liveProfile ?? resume.structured_json);
  // 简历缩略（收起时常显）：画像 summary 优先，raw_text 摘录兜底
  const digest = resumeDigest({
    structured_json: liveProfile ?? resume.structured_json,
    raw_text: resume.raw_text,
  });
  // Markdown 简历：摘录行读剥离后的纯文本，全文按 Markdown 渲染；PDF/粘贴档案维持纯文本
  const isMarkdown = isMarkdownResume(resume.storage_path);
  const rawExcerpt = resumeRawExcerpt(
    isMarkdown ? stripMarkdown(resume.raw_text ?? "") : resume.raw_text,
  );

  // 幂等端点：已生成直接返回；展开兜底与上传预热并发时靠 generatingRef 去重
  async function ensureProfile() {
    if (generatingRef.current) return;
    generatingRef.current = true;
    setProfileBusy(true);
    setProfileFailed(false);
    try {
      const res = await fetch("/api/resume/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeId: resume.id }),
      });
      if (!res.ok) {
        setProfileFailed(true);
        return;
      }
      const data = (await res.json()) as { profile?: unknown };
      if (data.profile) {
        setLiveProfile(data.profile);
      } else {
        setProfileFailed(true);
      }
    } catch {
      setProfileFailed(true);
    } finally {
      generatingRef.current = false;
      setProfileBusy(false);
    }
  }

  function toggleExpanded() {
    const next = !expanded;
    setExpanded(next);
    // 展开时画像还没生成（含存量旧档案）→ 就地兜底触发，生成完原地刷新
    if (next && !profile) void ensureProfile();
  }

  async function saveName() {
    if (renameBusy) return;
    const name = nameDraft.trim().slice(0, 100);
    setRenameBusy(true);
    try {
      const { error } = await supabase
        .from("resumes")
        .update({ name: name || null })
        .eq("id", resume.id);
      if (error) {
        onError();
        return;
      }
      setEditingName(false);
      onRenamed();
    } catch {
      onError();
    } finally {
      setRenameBusy(false);
    }
  }

  // 销档（B6）：先销索引行（ cascade 清面试记录），再尽力而为清 Storage 原件——
  // 顺序反过来会在行删除失败时留下「指向已删原件」的孤儿行
  async function destroy() {
    // 确认弹窗已前置：此函数由 ConfirmDialog 的 onConfirm 调用
    setDeleting(true);
    try {
      const { error } = await supabase.from("resumes").delete().eq("id", resume.id);
      if (error) {
        onError();
        return;
      }
      if (resume.storage_path) {
        // Storage 清理失败仅记日志：行已销毁，残留原件不影响数据正确性
        const { error: storageError } = await supabase.storage
          .from("resumes")
          .remove([resume.storage_path]);
        if (storageError) {
          console.error("[resumes] storage remove failed:", storageError.message);
        }
      }
      onDeleted();
    } catch {
      onError();
    } finally {
      setDeleting(false);
    }
  }

  const title = resume.name || "简历 · " + new Date(resume.created_at).toLocaleDateString("zh-CN");
  return (
    <li className="panel flex min-w-0 flex-col gap-4 transition-shadow hover:shadow-sm">
      <button className="min-w-0 flex-1 text-left" onClick={toggleExpanded}>
        <div className="flex items-center gap-3">
          <FileText className="shrink-0 text-ink-blue" />
          <h2 className="truncate font-semibold">{title}</h2>
        </div>
        <p className="my-3 text-xs text-pencil">
          {new Date(resume.created_at).toLocaleDateString("zh-CN")}
        </p>
        <p className="line-clamp-2 break-all text-sm leading-6 text-pencil">{digest}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {profile?.skills.map((skill) => (
            <span key={skill} className="tag break-all">
              {skill}
            </span>
          ))}
        </div>
      </button>
      <footer className="flex items-center justify-between border-t pt-3 text-sm">
        <button onClick={toggleExpanded}>查看详情</button>
        <Link
          className="flex items-center gap-1 text-ink-blue"
          href={`/interview/new?resume=${resume.id}`}
        >
          开始面试
          <ArrowUpRight size={16} />
        </Link>
      </footer>
      {expanded && (
        <Sheet drawer title="简历详情" onClose={() => setExpanded(false)}>
          <div className="flex items-center gap-2">
            {editingName ? (
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  autoFocus
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void saveName();
                    if (e.key === "Escape") setEditingName(false);
                  }}
                  placeholder={COPY.resumes.namePlaceholder}
                  maxLength={100}
                  aria-label={COPY.resumes.renameLabel}
                  className="min-w-0 flex-1 rounded-lg border border-ink/20 bg-transparent px-2 py-1 text-sm focus-visible:border-ink-blue focus-visible:outline-none"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-lg text-pencil hover:text-ink"
                  disabled={renameBusy}
                  onClick={() => void saveName()}
                >
                  {renameBusy ? COPY.resumes.renaming : COPY.resumes.renameSave}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-lg text-pencil hover:text-ink"
                  disabled={renameBusy}
                  onClick={() => setEditingName(false)}
                >
                  {COPY.resumes.renameCancel}
                </Button>
              </span>
            ) : (
              <>
                {resume.name && (
                  <span className="min-w-0 truncate font-medium text-ink">{resume.name}</span>
                )}
                <button
                  type="button"
                  className="shrink-0 text-sm text-pencil underline decoration-ink/20 underline-offset-4 hover:text-ink"
                  onClick={() => {
                    setNameDraft(resume.name ?? "");
                    setEditingName(true);
                  }}
                >
                  {resume.name ? COPY.resumes.renameLabel : COPY.resumes.nameAdd}
                </button>
              </>
            )}
          </div>
          <h3 className="mt-6 font-semibold">AI 简历分析</h3>
          <div className="mt-3 space-y-4">
            {/* 画像层（叠加）：LLM 结构化摘要+考察点；生成中/失败就地反馈，失败可重试 */}
            {profile ? (
              <div className="border-l-2 border-ink/20 pl-4">
                <p className="text-sm leading-6 text-ink/80">
                  {profile.summary}
                  {profile.truncated ? "……" : ""}
                </p>
                {profile.skills.length > 0 && (
                  <ul aria-label={COPY.interview.skillTagLabel} className="mt-3 flex flex-wrap gap-1.5">
                    {profile.skills.map((skill) => (
                      <li key={skill} className="tag text-sm text-ink/70">
                        {skill}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : profileBusy ? (
              <p className="border-l-2 border-ink/20 pl-4 text-sm leading-6 text-pencil">
                {COPY.resumes.profileGenerating}
              </p>
            ) : profileFailed ? (
              <p className="flex items-center gap-3 border-l-2 border-ink/20 pl-4 text-sm leading-6 text-pencil">
                {COPY.resumes.profileFailed}
                <button
                  type="button"
                  className="text-sm text-ink/70 underline decoration-ink/30 underline-offset-4 hover:text-ink"
                  onClick={() => void ensureProfile()}
                >
                  {COPY.resumes.profileRetry}
                </button>
              </p>
            ) : null}
            {/* 原文区（常显）：摘录默认，全文限高滚动按需——展示简历内容的主力 */}
            <h3 className="font-semibold">简历原文</h3>
            {rawExcerpt.text && (
              <div className="border-l-2 border-ink/20 pl-4">
                {fullText ? (
                  isMarkdown ? (
                    <div className="max-h-72 overflow-y-auto">
                      <MarkdownContent content={resume.raw_text ?? ""} />
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto whitespace-pre-wrap text-sm leading-6 text-ink/80">
                      {resume.raw_text}
                    </div>
                  )
                ) : (
                  <p className="text-sm leading-6 text-ink/80">
                    {rawExcerpt.text}
                    {rawExcerpt.truncated ? "……" : ""}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setFullText((v) => !v)}
                  className="mt-2 text-sm text-pencil underline decoration-ink/20 underline-offset-4 hover:text-ink"
                >
                  {fullText ? COPY.resumes.rawCollapse : COPY.resumes.rawFull}
                </button>
              </div>
            )}
          </div>

          <Button
            className="mt-6"
            variant="destructive"
            disabled={deleting}
            onClick={() => {
              setExpanded(false);
              setConfirmOpen(true);
            }}
          >
            删除简历
          </Button>
        </Sheet>
      )}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={COPY.resumes.deleteTitle}
        description={COPY.resumes.deleteConfirm}
        confirmLabel={COPY.resumes.deleteButton}
        destructive
        onConfirm={() => void destroy()}
      />
    </li>
  );
}

export default function ResumesPage() {
  const supabase = createSupabaseBrowserClient();
  const [resumes, setResumes] = useState<ResumeRow[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("resumes")
      .select("id, created_at, storage_path, structured_json, raw_text, name")
      .order("created_at", { ascending: false });
    if (error) {
      setListError(COPY.resumes.loadFailed);
      return;
    }
    setListError(null);
    setResumes((data ?? []) as ResumeRow[]);
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from("resumes")
        .select("id, created_at, storage_path, structured_json, raw_text, name")
        .order("created_at", { ascending: false });
      if (cancelled) return;
      if (error) {
        setListError(COPY.resumes.loadFailed);
        return;
      }
      setListError(null);
      setResumes((data ?? []) as ResumeRow[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const [adding, setAdding] = useState(false);
  const router = useRouter();
  return (
    <main className="workspace">
      <header className="mb-8 flex items-center justify-between">
        <h1 className="page-title">简历库</h1>
        <Button onClick={() => setAdding(true)}>
          <Plus />
          添加简历
        </Button>
      </header>
      {adding && (
        <Sheet title="添加简历" onClose={() => setAdding(false)}>
          <AddResume
            onCreated={() => {
              setAdding(false);
              setNotice("简历已添加");
              void load();
            }}
          />
        </Sheet>
      )}
      {notice && (
        <p role="status" className="mb-4 text-sm text-pencil">
          {notice}
        </p>
      )}
      {listError && <ErrorAnnotation text={listError} />}
      {!listError && !resumes && <p>正在加载简历…</p>}
      {resumes?.length === 0 && (
        <div className="panel py-20 text-center">
          <FileText className="mx-auto mb-4 text-ink-blue" size={32} />
          添加第一份简历，按项目和技能定制面试题。
        </div>
      )}
      <ul className="grid gap-5 lg:grid-cols-2">
        {resumes?.map((resume) => (
          <ResumeCard
            key={resume.id}
            resume={resume}
            onDeleted={() => {
              void load();
              router.refresh();
            }}
            onRenamed={() => void load()}
            onError={() => setListError("操作失败，请重试。")}
          />
        ))}
      </ul>
    </main>
  );
}
