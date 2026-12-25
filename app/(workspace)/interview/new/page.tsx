import { createSupabaseServerClient } from "@/lib/supabase/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { COPY } from "@/lib/copy";
import { optionalEnv } from "@/lib/env";
import { getMaskedLlmSettings } from "@/lib/settings/service";
import { requireUser } from "@/lib/supabase/server";
import { InterviewForm } from "./interview-form";

export const metadata = { title: "开始面试 · 面镜 Mirror" };

export default async function InterviewNewPage({
  searchParams,
}: {
  searchParams: Promise<{ resume?: string; retry?: string }>;
}) {
  const user = await requireUser().catch(() => redirect("/login"));
  const { resume, retry } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const previous = retry
    ? (
        await supabase
          .from("interviews")
          .select(
            "resume_id,position,jd_text,mode,question_count,interview_type,target_questions,difficulty",
          )
          .eq("user_id", user.id)
          .eq("id", retry)
          .eq("status", "completed")
          .maybeSingle()
      ).data
    : null;
  const masked = await getMaskedLlmSettings(user.id);
  const userLlmReady = Boolean(masked.llmBaseUrl || masked.hasKey || masked.llmChatModel);
  const envLlmReady = Boolean(
    optionalEnv("LLM_BASE_URL") && optionalEnv("LLM_API_KEY") && optionalEnv("LLM_CHAT_MODEL"),
  );
  const copy = COPY.dashboard;

  return (
    <InterviewForm
      key={retry || resume}
      previous={previous}
      selected={resume}
      notice={
        !userLlmReady &&
        !envLlmReady && (
          <p className="mt-6 text-center text-sm text-pencil">
            {copy.llmMissingNotice}{" "}
            <Link href="/settings" className="underline underline-offset-4">
              {copy.gotoSettings}
            </Link>
          </p>
        )
      }
    />
  );
}
