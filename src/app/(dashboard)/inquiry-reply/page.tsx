import { PageHeader } from "@/components/backoffice/ui";
import { InquiryAiSettingsForm } from "@/components/inquiry-reply/inquiry-ai-settings-form";
import { getInquiryAiSettings } from "@/lib/inquiry-reply-ai";
import { isFullAccess } from "@/lib/roles";
import { requireDashboardSession } from "../_lib/page-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "문의 자동 답변" };

export default async function InquiryReplyPage() {
  // 저장 액션(saveInquiryAiSettings)과 같은 기준 — 원장·시스템 관리자만
  await requireDashboardSession(isFullAccess);
  const settings = await getInquiryAiSettings();

  return (
    <>
      <PageHeader
        title="문의 자동 답변"
        description="시설 안내를 적어 두면 AI가 문의 답변 초안을 쓰고, 안내에 답이 있는 단순 질문은 바로 답해요."
      />
      <InquiryAiSettingsForm initial={settings} />
    </>
  );
}
