"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "@/components/dashboard/sign-out-button";
import { COPY } from "@/lib/copy";
import { interviewRecordHref } from "@/lib/interview/record-link";

const destinations = [
  { href: "/interview/new", label: "新建面试", mark: "+" },
  { href: "/dashboard", label: "面试记录", mark: "≡" },
  { href: "/resumes", label: "简历档案库", mark: "▤" },
];

const statusLabels: Record<string, string> = {
  ready: COPY.dashboard.statusReady,
  in_progress: COPY.dashboard.statusInProgress,
  completed: COPY.dashboard.statusCompleted,
  generating: COPY.dashboard.statusGenerating,
  draft: COPY.dashboard.statusDraft,
  abandoned: COPY.dashboard.statusAbandoned,
};

export function WorkspaceNavigation({ name, records, loadFailed }: {
  name: string;
  records: { id: string; position: string; status: string }[];
  loadFailed: boolean;
}) {
  const pathname = usePathname();
  const menu = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) menu.current?.close();
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const close = () => menu.current?.close();
  const linkStyle = "block rounded-sm px-3 py-2.5 text-sm hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-ink-blue";

  function navigation(mobile: boolean) {
    return (
      <div className="flex min-h-full flex-col p-4">
        <div className="mb-6 flex items-center justify-between gap-2 px-3 pt-2">
          <span className="font-heading text-2xl font-semibold tracking-widest">{COPY.dashboard.brand}</span>
          {mobile && <button type="button" className={linkStyle} onClick={close}>关闭</button>}
        </div>
        <nav aria-label="工作台">
          {destinations.map(({ href, label, mark }) => (
            <Link key={href} href={href} onNavigate={close}
              aria-current={pathname === href ? "page" : undefined}
              className={`${linkStyle} flex items-center gap-3 aria-[current=page]:bg-ink-blue/10 aria-[current=page]:font-semibold aria-[current=page]:text-ink-blue`}>
              <span aria-hidden className="w-5 text-center font-mono text-lg leading-none">{mark}</span>
              {label}
            </Link>
          ))}
        </nav>
        <nav aria-label="最近面试" className="mt-7 flex-1 border-t border-ink/15 pt-5">
          <h2 className="px-3 pb-2 text-xs font-semibold tracking-widest text-pencil">最近面试</h2>
          {loadFailed ? (
            <p className="px-3 text-sm text-pencil">{COPY.dashboard.loadFailed}</p>
          ) : records.length === 0 ? (
            <p className="px-3 text-sm leading-6 text-pencil">开始第一场面试后，记录会显示在这里。</p>
          ) : (
            <ul>
              {records.map(({ id, position, status }) => {
                const href = interviewRecordHref(status, id);
                const details = (
                  <>
                    <span className="block truncate" title={position}>{position}</span>
                    <span className="mt-0.5 block text-xs text-pencil">
                      {statusLabels[status] ?? status}
                      {status === "completed" ? " · 查看报告" : href ? " · 进入面试" : ""}
                    </span>
                  </>
                );
                return (
                  <li key={id}>
                    {href ? <Link className={linkStyle} href={href} onNavigate={close}>{details}</Link>
                      : <div className="px-3 py-2.5 text-sm">{details}</div>}
                  </li>
                );
              })}
            </ul>
          )}
        </nav>
        <div className="mt-6 border-t border-ink/15 pt-3">
          <Link href="/settings" onNavigate={close} className={linkStyle} aria-current={pathname === "/settings" ? "page" : undefined}>{COPY.dashboard.navSettings}</Link>
          <div className="flex items-center justify-between gap-1 px-3">
            <span title={name} className="min-w-0 truncate text-sm">{name}</span>
            <SignOutButton />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-ink/15 bg-[#f3f1eb] md:block">
        {navigation(false)}
      </aside>
      <header className="flex items-center gap-3 border-b border-ink/15 bg-[#f3f1eb] px-4 py-2 md:hidden">
        <button type="button" aria-haspopup="dialog" aria-controls="workspace-menu" aria-expanded={open}
          className={linkStyle} onClick={() => { menu.current?.showModal(); setOpen(true); }}>
          ☰ <span className="ml-1">菜单</span>
        </button>
        <span className="font-heading font-semibold tracking-widest">{COPY.dashboard.brand}</span>
      </header>
      <dialog ref={menu} id="workspace-menu" aria-label="工作台菜单" onClose={() => setOpen(false)}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[calc(100vw-2rem)] overflow-y-auto bg-[#f3f1eb] text-ink backdrop:bg-ink/30">
        {navigation(true)}
      </dialog>
    </>
  );
}
