"use client";

import { Sheet } from "@/components/ui/sheet";
import { Ellipsis } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog, NoticeDialog } from "@/components/ui/confirm-dialog";
import { COPY } from "@/lib/copy";

export function DeleteInterviewButton({ interviewId }: { interviewId: string }) {
  const [menu, setMenu] = useState(false);
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorOpen, setErrorOpen] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const copy = COPY.dashboard;

  async function destroy() {
    setConfirmOpen(false);
    setDeleting(true);
    try {
      const res = await fetch(`/api/interview/${interviewId}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorText(body?.error ?? copy.deleteFailed);
        setErrorOpen(true);
        return;
      }
      router.refresh();
    } catch {
      setErrorText(copy.deleteFailed);
      setErrorOpen(true);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <button
        disabled={deleting}
        onClick={() => setMenu(true)}
        aria-label="更多操作"
        className="choice px-2"
      >
        <Ellipsis size={18} />
      </button>
      {menu && (
        <Sheet title="更多操作" onClose={() => setMenu(false)}>
          <button
            className="choice text-ink-red"
            onClick={() => {
              setMenu(false);
              setConfirmOpen(true);
            }}
          >
            删除面试记录
          </button>
        </Sheet>
      )}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={copy.deleteLabel}
        description={copy.deleteConfirm}
        confirmLabel={copy.deleteLabel}
        destructive
        onConfirm={() => void destroy()}
      />
      <NoticeDialog
        open={errorOpen}
        onOpenChange={setErrorOpen}
        title={copy.deleteFailedTitle}
        description={errorText}
      />
    </>
  );
}
