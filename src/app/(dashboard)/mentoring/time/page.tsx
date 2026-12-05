import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canViewMentoringTime } from "@/lib/roles";
import { isMentoringDue } from "@/lib/mentoring-view";
import { PageHeader } from "@/components/backoffice/ui";
import { DateRangeToolbar } from "@/components/ui/date-range-toolbar";
import { MentoringTimeDashboard } from "@/components/mentoring/mentoring-time-dashboard";

export const revalidate = 10;

const SHORT_LABEL = "15분";

function parseDate(s: string | undefined, fallback: Date) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return fallback;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return Number.isNaN(dt.getTime()) ? fallback : dt;
}

export default async function MentoringTimePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const session = await auth();
  if (!canViewMentoringTime(session?.user?.role)) redirect("/mentoring");

  const now = new Date();
  const { from: fromParam, to: toParam } = await searchParams;
  const hasRange = Boolean(fromParam || toParam);
  const toIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const rangeFrom = hasRange ? parseDate(fromParam, new Date(2000, 0, 1)) : null;
  const rangeToInput = hasRange ? parseDate(toParam, now) : null;
  const rangeTo = rangeToInput
    ? new Date(rangeToInput.getFullYear(), rangeToInput.getMonth(), rangeToInput.getDate(), 23, 59, 59)
    : null;

  const mentorings = await prisma.mentoring.findMany({
    where: {
      status: { not: "CANCELLED" },
      ...(hasRange ? { scheduledAt: { gte: rangeFrom!, lte: rangeTo! } } : {}),
    },
    select: {
      id: true,
      scheduledAt: true,
      scheduledTimeStart: true,
      actualDate: true,
      actualStartTime: true,
      actualEndTime: true,
      status: true,
      student: { select: { name: true } },
      mentor: { select: { id: true, name: true } },
    },
    orderBy: { scheduledAt: "desc" },
  });

  const rows = mentorings.map((m) => ({
    id: m.id,
    studentName: m.student.name,
    mentorId: m.mentor.id,
    mentorName: m.mentor.name,
    date: (m.actualDate ?? m.scheduledAt).toISOString(),
    start: m.actualStartTime,
    end: m.actualEndTime,
    status: m.status,
    // 아직 하지 않은 예정 건 — "시간 미기록"으로 세지 않는다
    upcoming: m.status !== "COMPLETED" && !isMentoringDue(m, now),
  }));

  return (
    <>
      <PageHeader
        back={{ href: "/mentoring", label: "멘토링" }}
        title="멘토링 시간 관리"
        description={`멘토별 진행 시간을 모아 보고, ${SHORT_LABEL} 미만으로 짧게 끝난 세션을 확인해요`}
      />
      <MentoringTimeDashboard
        rows={rows}
        filters={
          <DateRangeToolbar
            initialFrom={rangeFrom ? toIso(rangeFrom) : ""}
            initialTo={rangeToInput ? toIso(rangeToInput) : ""}
            basePath="/mentoring/time"
            className="flex-wrap"
          />
        }
      />
    </>
  );
}
