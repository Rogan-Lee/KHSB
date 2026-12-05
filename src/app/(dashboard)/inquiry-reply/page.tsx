import { PageHeader } from "@/components/backoffice/ui";
import { InquiryAiSettingsForm } from "@/components/inquiry-reply/inquiry-ai-settings-form";
import { InquiryTest } from "@/components/inquiry-reply/inquiry-test";
import { KnowledgeDocs } from "@/components/inquiry-reply/knowledge-docs";
import { getInquiryAiSettings, getKnowledgeDocs } from "@/lib/inquiry-reply-ai";
import { isFullAccess } from "@/lib/roles";
import { requireDashboardSession } from "../_lib/page-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "문의 자동 답변" };

export default async function InquiryReplyPage() {
  // 저장 액션(src/actions/inquiry-reply.ts)과 같은 기준 — 원장·시스템 관리자만
  await requireDashboardSession(isFullAccess);
  const settings = await getInquiryAiSettings();
  const docs = await getKnowledgeDocs(settings);

  return (
    <>
      <PageHeader
        title="문의 자동 답변"
        description="문서를 적어 두면 AI가 문의 답변 초안을 쓰고, 정해 둔 이름으로 먼저 응대해요."
      />
      <div className="flex max-w-3xl flex-col gap-x6">
        <InquiryAiSettingsForm initial={settings} />
        <KnowledgeDocs docs={docs} />
        <InquiryTest />
      </div>
    </>
  );
}
