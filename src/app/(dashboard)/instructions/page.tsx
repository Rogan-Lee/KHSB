import { getInquiryAiSettings } from "@/lib/inquiry-reply-ai";
import { prisma } from "@/lib/prisma";
import { getInstructionInbox, getParentOptionsByStudent } from "@/lib/student-instructions";
import { InstructionBoard } from "@/components/instructions/instruction-board";
import { PageHeader, StatusBadge } from "@/components/backoffice/ui";
import { requireDashboardSession } from "../_lib/page-guard";
import { NOT_DEMO } from "@/lib/student-filters";

export const dynamic = "force-dynamic";
export const metadata = { title: "학생 지시" };

export default async function InstructionsPage() {
  // 온라인 직원 포함 직원 전체 (가족 톡방과 같은 기준)
  const session = await requireDashboardSession();

  const [inbox, parentsByStudent, students, ai] = await Promise.all([
    getInstructionInbox(),
    getParentOptionsByStudent(session.user.id),
    prisma.student.findMany({
      where: { ...NOT_DEMO, status: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, grade: true },
    }),
    getInquiryAiSettings(),
  ]);

  return (
    <>
      <PageHeader
        title="학생 지시"
        meta={
          inbox.pending.length > 0 ? (
            <StatusBadge tone="warn" size="large">처리할 요청 {inbox.pending.length}건</StatusBadge>
          ) : undefined
        }
        description="학부모 요청을 학생에게 줄 지시로 바꿔 보내요. 학생에게는 보낸 사람 이름만 보여요. 앱으로 온 문의에는 답장도 보낼 수 있어요."
      />

      <InstructionBoard
        inbox={inbox}
        students={students}
        parentsByStudent={parentsByStudent}
        aiEnabled={ai.enabled}
      />
    </>
  );
}
