import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { getMaskedLlmSettings } from "@/lib/settings/service";
import { LlmSettingsForm } from "@/components/settings/llm-settings-form";
import { COPY } from "@/lib/copy";

export const metadata = { title: COPY.settings.title };

export default async function SettingsPage() {
  // 页面在 middleware PROTECTED 名单内，这里再兜一层归属校验
  let user;
  try {
    user = await requireUser();
  } catch {
    redirect("/login");
  }

  // 服务端壳直接取掩码形态作初始值（与 GET /api/settings 同一数据源）
  const masked = await getMaskedLlmSettings(user.id);
  return (
    <main className="workspace">
      <h1 className="page-title">设置</h1>
      <LlmSettingsForm initial={masked} />
    </main>
  );
}
