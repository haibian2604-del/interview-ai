"use client";
import { useRef, useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export function Sheet({
  title,
  children,
  onClose,
  drawer = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={`fixed bg-white text-ink shadow-xl backdrop:bg-ink/25 w-full [overflow-wrap:anywhere] ${drawer ? "inset-y-0 mr-0 ml-auto h-dvh max-h-none max-w-[min(32rem,100vw)]" : "m-auto max-w-[min(30rem,92vw)] rounded-3xl"}`}
    >
      <div className="min-h-full p-5 sm:p-7">
        <header className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-semibold">{title}</h2>
          <button aria-label="关闭" className="choice" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
