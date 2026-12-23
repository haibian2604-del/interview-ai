import Link from "next/link";
import { redirect } from "next/navigation";
import { COPY } from "@/lib/copy";
import { optionalEnv } from "@/lib/env";
import { getMaskedLlmSettings } from "@/lib/settings/service";
import { requireUser } from "@/lib/supabase/server";
import { InterviewForm } from "./interview-form";

export const metadata = { title: "开始面试 · 面镜 Mirror" };

export default async function InterviewNewPage() {
  const user = await requireUser().catch(() => redirect("/login"));
  const masked = await getMaskedLlmSettings(user.id);
  const userLlmReady = Boolean(masked.llmBaseUrl || masked.hasKey || masked.llmChatModel);
  const envLlmReady = Boolean(
    optionalEnv("LLM_BASE_URL") && optionalEnv("LLM_API_KEY") && optionalEnv("LLM_CHAT_MODEL"),
  );
  const copy = COPY.dashboard;

  return (
    <InterviewForm notice={!userLlmReady && (
      <p className={`mt-5 border px-4 py-3 text-sm ${envLlmReady ? "border-ink/20 bg-ink/[0.03]" : "border-ink-red/60 bg-ink-red/[0.04]"}`}>
        {envLlmReady ? copy.llmFallbackNotice : copy.llmMissingNotice}{" "}
        <Link href="/settings" className="underline underline-offset-4">
          {copy.gotoSettings}
        </Link>
      </p>
    )} />
  );
}
