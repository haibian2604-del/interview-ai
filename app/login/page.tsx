"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
import { safeNextPath } from "@/lib/navigation/next-path";
import { COPY } from "@/lib/copy";

function LoginCover() {
  const supabase = createSupabaseBrowserClient();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [emailError, setEmailError] = useState(false);
  const hasAuthError = searchParams.get("error") === "auth";
  // B9：登录后回跳来源页——next 校验后拼进两条登录流的回调地址。
  // 拼接必须在事件处理器内做（window.location 浏览器才有）：渲染期取 location 会让 SSR 整页崩
  const next = safeNextPath(searchParams.get("next"));
  function buildCallbackUrl(): string {
    const origin = window.location.origin;
    return next ? `${origin}/auth/callback?next=${encodeURIComponent(next)}` : `${origin}/auth/callback`;
  }

  async function sendMagicLink() {
    setEmailError(false);
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: buildCallbackUrl() },
    });
    if (error) {
      setEmailError(true);
      return;
    }
    setSent(true);
  }

  const [busy, setBusy] = useState(false);
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-sm text-center">
        <div className="flex items-center justify-center gap-2 text-xl font-semibold">
          <span className="mirror-mark text-4xl" />
          面镜 Mirror
        </div>
        <h1 className="page-title mt-9 mb-6">欢迎使用面镜</h1>
        {hasAuthError && <ErrorAnnotation text={COPY.login.authError} />}
        {sent ? (
          <p role="status">{COPY.login.sent}</p>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy) return;
              setBusy(true);
              try {
                await sendMagicLink();
              } catch {
                setEmailError(true);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Input
              type="email"
              required
              aria-label="邮箱"
              autoComplete="email"
              placeholder="输入你的邮箱地址"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-12 bg-white px-4"
            />
            {emailError && <ErrorAnnotation text={COPY.login.emailError} />}
            <Button type="submit" disabled={busy} className="h-12 w-full">
              {busy ? "发送中…" : COPY.login.magicLink}
            </Button>
            <p className="text-sm text-pencil">通过邮箱登录，无需密码</p>
          </form>
        )}
      </div>
    </main>
  );
}
export default function LoginPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-paper" />}>
      <LoginCover />
    </Suspense>
  );
}
