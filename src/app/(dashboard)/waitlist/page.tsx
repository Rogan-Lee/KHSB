import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isStaff } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { markSeen } from "@/lib/sidebar-badges";
import { normalizeDigits } from "@/lib/token-auth";
import { ShareApplyButton, WaitlistAdmin } from "@/components/waitlist/waitlist-admin";
import { PageHeader } from "@/components/backoffice/ui";
import { NOT_DEMO } from "@/lib/student-filters";
import { getInquiryAiSettings } from "@/lib/inquiry-reply-ai";

export const dynamic = "force-dynamic";

export default async function WaitlistAdminPage() {
  const session = await auth();
  if (!session?.user) redirect("/sign-in");
  if (!isStaff(session.user.role)) redirect("/");

  const [seenSince, branches, entries, grouped, students, prospectConsultations, inquiryAi] = await Promise.all([
    // 사이드바 "새 신청" 숫자를 이 직원 기준으로 비운다. 직전에 본 시각은 목록의 "새" 표시 기준
    markSeen("waitlist", session.user.id),
    prisma.branch.findMany({
      orderBy: { sortOrder: "asc" },
      include: { programs: { orderBy: { sortOrder: "asc" } } },
    }),
    prisma.waitlist.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        branch: { select: { name: true } },
        program: { select: { name: true } },
        events: {
          orderBy: { createdAt: "asc" },
          select: { id: true, type: true, method: true, status: true, detail: true, actorName: true, createdAt: true },
        },
      },
    }),
    prisma.waitlist.groupBy({
      by: ["branchId", "programId", "status", "kind"],
      _count: { _all: true },
    }),
    prisma.student.findMany({
      where: { ...NOT_DEMO, status: "ACTIVE" },
      select: { id: true, name: true, grade: true, phone: true, parentPhone: true },
      orderBy: { name: "asc" },
    }),
    // 신규 상담(예비 원생) 면담 — 대기자와 이어진 칸이 없어 전화번호로 맞춘다
    prisma.directorConsultation.findMany({
      where: { studentId: null, prospectPhone: { not: null } },
      select: { id: true, prospectPhone: true, scheduledAt: true, actualDate: true, status: true },
      orderBy: { createdAt: "asc" },
    }),
    getInquiryAiSettings(),
  ]);

  const consultationsByPhone = new Map<string, { id: string; at: string | null; status: string }[]>();
  for (const c of prospectConsultations) {
    const d = normalizeDigits(c.prospectPhone ?? "");
    if (!d) continue;
    const list = consultationsByPhone.get(d) ?? [];
    list.push({ id: c.id, at: (c.actualDate ?? c.scheduledAt)?.toISOString() ?? null, status: c.status });
    consultationsByPhone.set(d, list);
  }

  // 전화번호(학생 본인+학부모) → 학생 매칭 맵
  const phoneToStudent = new Map<string, { id: string; name: string; grade: string }>();
  for (const s of students) {
    const lite = { id: s.id, name: s.name, grade: s.grade };
    for (const p of [s.phone, s.parentPhone]) {
      const d = normalizeDigits(p ?? "");
      if (d) phoneToStudent.set(d, lite);
    }
  }

  // 정원 집계: 지점별 / 프로그램별 등록(ENROLLED)·대기(WAITING) 수
  const branchEnrolled = new Map<string, number>();
  const branchWaiting = new Map<string, number>();
  const programEnrolled = new Map<string, number>();
  const programWaiting = new Map<string, number>();
  for (const g of grouped) {
    const n = g._count._all;
    if (g.status === "ENROLLED") {
      branchEnrolled.set(g.branchId, (branchEnrolled.get(g.branchId) ?? 0) + n);
      if (g.programId) programEnrolled.set(g.programId, (programEnrolled.get(g.programId) ?? 0) + n);
    } else if (g.status === "WAITING" && g.kind === "WAITLIST") {
      // 단순 문의(INQUIRY)는 대기 집계에서 제외
      branchWaiting.set(g.branchId, (branchWaiting.get(g.branchId) ?? 0) + n);
      if (g.programId) programWaiting.set(g.programId, (programWaiting.get(g.programId) ?? 0) + n);
    }
  }

  return (
    <>
      <PageHeader
        title="대기자 관리"
        description="공개 신청 링크(/apply)로 들어온 문의·대기 신청을 관리하고, 지점·프로그램·정원을 설정해요."
        actions={<ShareApplyButton />}
      />

      <WaitlistAdmin
        seenSince={seenSince.toISOString()}
        now={new Date().toISOString()}
        aiEnabled={inquiryAi.enabled}
        branches={branches.map((b) => ({
          id: b.id,
          name: b.name,
          slug: b.slug,
          waitStatus: b.waitStatus,
          notice: b.notice,
          isActive: b.isActive,
          capacity: b.capacity,
          enrolled: branchEnrolled.get(b.id) ?? 0,
          waiting: branchWaiting.get(b.id) ?? 0,
          programs: b.programs.map((p) => ({
            id: p.id,
            name: p.name,
            isActive: p.isActive,
            capacity: p.capacity,
            enrolled: programEnrolled.get(p.id) ?? 0,
            waiting: programWaiting.get(p.id) ?? 0,
          })),
        }))}
        students={students.map((s) => ({ id: s.id, name: s.name, grade: s.grade }))}
        entries={entries.map((e) => ({
          id: e.id,
          name: e.name,
          school: e.school,
          grade: e.grade,
          phone: e.phone,
          parentPhone: e.parentPhone,
          studentPhone: e.studentPhone,
          branchId: e.branchId,
          branchName: e.branch.name,
          programId: e.programId,
          programName: e.program?.name ?? null,
          gender: e.gender,
          gradeType: e.gradeType,
          kind: e.kind,
          entryPreference: e.entryPreference,
          winterGrade: e.winterGrade,
          referrerName: e.referrerName,
          phoneVerifiedAt: e.phoneVerifiedAt?.toISOString() ?? null,
          status: e.status,
          studentId: e.studentId,
          matchedStudent: e.studentId
            ? students
                .filter((s) => s.id === e.studentId)
                .map((s) => ({ id: s.id, name: s.name, grade: s.grade }))[0] ?? null
            : [e.parentPhone, e.studentPhone, e.phone]
                .map((p) => phoneToStudent.get(normalizeDigits(p ?? "")))
                .find(Boolean) ?? null,
          note: e.note,
          cancelReason: e.cancelReason,
          guideToken: e.guideToken,
          guideContent: e.guideContent,
          createdAt: e.createdAt.toISOString(),
          invitedAt: e.invitedAt?.toISOString() ?? null,
          enrolledAt: e.enrolledAt?.toISOString() ?? null,
          cancelledAt: e.cancelledAt?.toISOString() ?? null,
          consultations: [
            ...new Set([e.parentPhone, e.studentPhone, e.phone].map((p) => normalizeDigits(p ?? "")).filter(Boolean)),
          ].flatMap((p) => consultationsByPhone.get(p) ?? []),
          source: e.source,
          events: e.events.map((ev) => ({ ...ev, createdAt: ev.createdAt.toISOString() })),
        }))}
      />
    </>
  );
}
