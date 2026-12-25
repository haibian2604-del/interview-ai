import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient, requireUser } from "@/lib/supabase/server";
import { ErrorAnnotation } from "@/components/ui/error-annotation";
import { buttonVariants } from "@/components/ui/button";
import { Records, type InterviewRow } from "./records";
import { COPY } from "@/lib/copy";
export const metadata = { title: "面试记录 · 面镜 Mirror" };

export default async function DashboardPage() {
  // 页面在 middleware PROTECTED 名单内，这里再兜一层归属校验
  let user;
  try {
    user = await requireUser();
  } catch {
    redirect("/login");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("interviews")
    .select(
      "id, position, interview_type, status, mode, current_question_index, question_count, target_questions, created_at, completed_at, reports(overall_score)",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const interviews = (data ?? []) as InterviewRow[];
  return (
    <main className="workspace">
      <header className="mb-8 flex items-center justify-between">
        <h1 className="page-title">面试记录</h1>
        <Link className={buttonVariants()} href="/interview/new">
          ＋ 开始面试
        </Link>
      </header>
      {error ? <ErrorAnnotation text={COPY.dashboard.loadFailed} /> : <Records rows={interviews} />}
    </main>
  );
}
