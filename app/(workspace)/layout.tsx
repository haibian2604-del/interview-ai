import { redirect } from "next/navigation";
import { WorkspaceNavigation } from "@/components/dashboard/workspace-navigation";
import { createSupabaseServerClient, requireUser } from "@/lib/supabase/server";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser().catch(() => redirect("/login"));
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("interviews")
    .select("id, position, status")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(5);

  const name = [user.user_metadata.full_name, user.user_metadata.name, user.user_metadata.user_name, user.email]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);

  return (
    <div className="min-h-dvh bg-paper text-ink md:grid md:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]">
      <WorkspaceNavigation name={name ?? "账号"} records={data ?? []} loadFailed={Boolean(error)} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
