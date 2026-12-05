import { getInquiryAiSettings } from "@/lib/inquiry-reply-ai";
import { getParentRequestInbox, REQUEST_STEP_LABEL } from "@/lib/parent-request-inbox";
import { prisma } from "@/lib/prisma";
import { NOT_DEMO } from "@/lib/student-filters";
import { PageHeader, StatusBadge } from "@/components/backoffice/ui";
import { DirectDeliveryDialog } from "@/components/instructions/direct-delivery-dialog";
import { RequestInbox } from "@/components/instructions/request-inbox";
import { requireDashboardSession } from "../_lib/page-guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "학부모 요청" };

export default async function ParentRequestsPage() {
  // 온라인 직원 포함 직원 전체 (가족 톡방과 같은 기준)
  await requireDashboardSession();

  const [inbox, students, ai] = await Promise.all([
    getParentRequestInbox(),
    prisma.student.findMany({
      where: { ...NOT_DEMO, status: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, grade: true },
    }),
    getInquiryAiSettings(),
  ]);

  return (
    <RequestInbox
      inbox={inbox}
      aiEnabled={ai.enabled}
      stepLabel={REQUEST_STEP_LABEL}
      header={
        <PageHeader
          title="학부모 요청"
          meta={
            inbox.counts.open > 0 ? (
              <StatusBadge tone="warn" size="large">처리할 요청 {inbox.counts.open}건</StatusBadge>
            ) : undefined
          }
          description="학부모 요청에 답하고, 학생에게 전달한 뒤 이행까지 확인해요."
          actions={<DirectDeliveryDialog students={students} />}
          className="mb-x4 md:mb-x6"
        />
      }
    />
  );
}
