"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { COPY } from "@/lib/copy";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Textarea } from "@/components/ui/textarea";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
// 画像后台预热：上传/粘贴成功后即触发，不阻塞页面；失败静默——展开简历时会兜底重试
function triggerProfileGeneration(resumeId: string) {
  void fetch("/api/resume/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resumeId }),
  }).catch(() => {});
}

export function AddResume({ onCreated }: { onCreated: (id: string) => void }) {
  const supabase = createSupabaseBrowserClient();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setFile(null);
    setPasteText("");
    setName("");
    const input = document.getElementById("resume-file") as HTMLInputElement | null;
    if (input) input.value = "";
  }

  // PDF 路径：交给 /api/resume/parse 誊录（Storage + 文本抽取）
  async function uploadPdf() {
    if (!file) {
      setError(COPY.resumes.uploadHint);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      if (name.trim()) form.append("name", name.trim());
      const res = await fetch("/api/resume/parse", { method: "POST", body: form });
      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        setError(
          detail?.error ??
            (res.status === 400
              ? COPY.resumes.notPdf
              : res.status === 422
                ? COPY.resumes.scanned
                : COPY.resumes.uploadFailed),
        );
        return;
      }
      const data = (await res.json()) as { resumeId: string };
      reset();
      triggerProfileGeneration(data.resumeId);
      onCreated(data.resumeId);
      router.refresh();
    } catch {
      setError(COPY.resumes.uploadFailed);
    } finally {
      setBusy(false);
    }
  }

  // 粘贴路径：平等的次入口，直接入卷（storage_path 留空）
  async function savePastedText() {
    const text = pasteText.trim();
    if (text.length < 50) {
      setError(COPY.resumes.pasteTooShort);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        setError(COPY.resumes.pasteFailed);
        return;
      }
      const { data, error: insertError } = await supabase
        .from("resumes")
        .insert({ user_id: auth.user.id, raw_text: text, name: name.trim() || null })
        .select("id")
        .single();
      if (insertError || !data) {
        setError(COPY.resumes.pasteFailed);
        return;
      }
      reset();
      triggerProfileGeneration(data.id);
      onCreated(data.id);
      router.refresh();
    } catch {
      setError(COPY.resumes.pasteFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {" "}
      {/* 命名（可选）：PDF 与粘贴共用，空 = 回落档案编号 */}
      <div className="space-y-2">
        <label htmlFor="resume-name" className="block text-xs tracking-wide text-pencil">
          {COPY.resumes.nameLabel}
        </label>
        <input
          id="resume-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={COPY.resumes.namePlaceholder}
          maxLength={100}
          className="block w-full rounded-lg border border-ink/20 bg-transparent px-2.5 py-2 text-sm focus-visible:border-ink-blue focus-visible:outline-none"
        />
      </div>
      {/* 主入口：PDF 誊录 */}
      <div className="space-y-2 border-t border-dashed border-ink/20 pt-5">
        <label htmlFor="resume-file" className="block text-xs tracking-wide text-pencil">
          {COPY.resumes.uploadLabel}
        </label>
        <input
          id="resume-file"
          type="file"
          accept="application/pdf,.md,.markdown"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full border border-ink/20 bg-transparent px-2.5 py-2 text-sm file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-ink/70 focus-visible:border-ink-blue focus-visible:outline-none"
        />
        <p className="text-xs leading-5 text-pencil">{COPY.resumes.uploadHint}</p>
        <Button className="w-full" disabled={busy} onClick={() => void uploadPdf()}>
          {busy ? COPY.resumes.uploading : COPY.resumes.uploadButton}
        </Button>
      </div>
      {/* 次入口：粘贴文本，效力等同 */}
      <div className="space-y-2 border-t border-dashed border-ink/20 pt-5">
        <label htmlFor="resume-paste" className="block text-xs tracking-wide text-pencil">
          {COPY.resumes.pasteLabel}
        </label>
        <Textarea
          id="resume-paste"
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder={COPY.resumes.pastePlaceholder}
          className="min-h-36 rounded-lg border-ink/20 focus-visible:border-ink-blue focus-visible:ring-ink-blue/25"
        />
        <p className="text-xs leading-5 text-pencil">{COPY.resumes.pasteHint}</p>
        <Button
          variant="outline"
          className="w-full rounded-lg"
          disabled={busy}
          onClick={() => void savePastedText()}
        >
          {busy ? COPY.resumes.saving : COPY.resumes.pasteButton}
        </Button>
      </div>
      {error && <ErrorAnnotation text={error} />}
    </div>
  );
}
