"use client";

import { SquarePen, History, Files, Settings, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "@/components/dashboard/sign-out-button";
import { COPY } from "@/lib/copy";
import { interviewRecordHref, statusLabels } from "@/lib/interview/record-link";

const destinations = [
  { href: "/interview/new", label: "开始面试", icon: SquarePen },
  { href: "/dashboard", label: "面试记录", icon: History },
  { href: "/resumes", label: "简历库", icon: Files },
];

export function WorkspaceNavigation({
  name,
  records,
  loadFailed,
}: {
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
  const linkStyle =
    "rounded-xl px-3 py-2.5 text-sm hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-ink-blue";

  function navigation(mobile: boolean) {
    return (
      <div className="flex min-h-full flex-col p-4">
        <div className="mb-6 flex items-center justify-between gap-2 px-3 pt-2">
          <span className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <span className="mirror-mark text-3xl align-middle" /> {COPY.dashboard.brand}
          </span>
          {mobile && (
            <button type="button" className={linkStyle} onClick={close}>
              关闭
            </button>
          )}
        </div>
        <nav aria-label="工作台">
          {destinations.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onNavigate={close}
              aria-current={pathname === href ? "page" : undefined}
              className={`${linkStyle} flex items-center gap-3 aria-[current=page]:bg-ink-blue/10 aria-[current=page]:font-semibold aria-[current=page]:text-ink-blue`}
            >
              <Icon size={18} />
              {label}
            </Link>
          ))}
        </nav>
        <nav aria-label="最近面试" className="mt-7 flex-1 border-t border-ink/10 pt-5">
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
                    <span className="block truncate" title={position}>
                      {position}
                    </span>
                    <span className="mt-0.5 block text-xs text-pencil">
                      {statusLabels[status] ?? status}
                      {status === "completed" ? " · 查看报告" : href ? " · 进入面试" : ""}
                    </span>
                  </>
                );
                return (
                  <li key={id}>
                    {href ? (
                      <Link className={`${linkStyle} block`} href={href} onNavigate={close}>
                        {details}
                      </Link>
                    ) : (
                      <div className="px-3 py-2.5 text-sm">{details}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </nav>
        <div className="mt-6 border-t border-ink/10 pt-3">
          <Link
            href="/settings"
            onNavigate={close}
            className={`${linkStyle} flex items-center gap-3 aria-[current=page]:bg-ink-blue/10 aria-[current=page]:text-ink-blue`}
            aria-current={pathname === "/settings" ? "page" : undefined}
          >
            <Settings size={18} />
            {COPY.dashboard.navSettings}
          </Link>
          <div className="flex items-center gap-2 px-2">
            <span
              aria-hidden
              className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-blue/10 text-sm font-semibold text-ink-blue"
            >
              {name[0].toUpperCase()}
            </span>
            <span title={name} className="min-w-0 flex-1 truncate text-sm">
              {name}
            </span>
            <SignOutButton />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-ink/10 bg-sidebar md:block">
        {navigation(false)}
      </aside>
      <header className="flex items-center gap-3 border-b border-ink/10 bg-sidebar px-4 py-2 md:hidden">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-controls="workspace-menu"
          aria-expanded={open}
          className={linkStyle}
          onClick={() => {
            menu.current?.showModal();
            setOpen(true);
          }}
        >
          <Menu size={19} className="inline" /> <span className="ml-1">菜单</span>
        </button>
        <span className="font-semibold tracking-tight">
          <span className="mirror-mark text-3xl align-middle" /> {COPY.dashboard.brand}
        </span>
      </header>
      <dialog
        ref={menu}
        id="workspace-menu"
        aria-label="工作台菜单"
        onClose={() => setOpen(false)}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[calc(100vw-2rem)] overflow-y-auto bg-sidebar text-ink backdrop:bg-ink/30"
      >
        {navigation(true)}
      </dialog>
    </>
  );
}
