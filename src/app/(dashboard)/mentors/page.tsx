export const revalidate = 30;

import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { MentorManager } from "@/components/mentors/mentor-manager";
import type { StaffMagicLinkRow } from "@/components/admin/staff-magic-link-panel";
import type { PayrollContract } from "@/generated/prisma";
import { isFullAccess, STAFF_ROLES } from "@/lib/roles";
import { NOT_DEMO } from "@/lib/student-filters";

export default async function MentorsPage() {
  const session = await auth();
  if (!isFullAccess(session?.user?.role)) redirect("/");

  const [mentors, schedules, links] = await Promise.all([
    prisma.user.findMany({
      // 직원 관리 노출 대상: STAFF_ROLES + 온라인 전용(CONSULTANT, MANAGER_MENTOR)
      where: { ...NOT_DEMO, role: { in: [...STAFF_ROLES, "CONSULTANT", "MANAGER_MENTOR"] } },
      select: { id: true, name: true, email: true, role: true, phone: true, status: true, terminationNote: true, terminatedAt: true },
      // 재직(ACTIVE) 먼저, 그 안에서 이름순
      orderBy: [{ status: "asc" }, { name: "asc" }],
    }),
    prisma.mentorSchedule.findMany({
      orderBy: [{ mentorId: "asc" }, { dayOfWeek: "asc" }],
    }),
    prisma.staffMagicLink.findMany({
      orderBy: { issuedAt: "desc" },
      select: {
        id: true, userId: true, token: true, issuedAt: true, expiresAt: true,
        revokedAt: true, lastAccessedAt: true, lastAccessIp: true, accessCount: true,
      },
    }),
  ]);

  // 계약 조회 (직원 한정) — 마스터-디테일 우측 '계약 내용'용
  const contracts = await prisma.payrollContract.findMany({
    where: { userId: { in: mentors.map((m) => m.id) } },
    orderBy: { effectiveFrom: "desc" },
  });

  // 직원별 매직링크 그룹핑 (ISO 직렬화 → 클라이언트 컴포넌트 전달)
  const linksByUser: Record<string, StaffMagicLinkRow[]> = {};
  for (const l of links) {
    (linksByUser[l.userId] ??= []).push({
      id: l.id,
      token: l.token,
      issuedAt: l.issuedAt.toISOString(),
      expiresAt: l.expiresAt.toISOString(),
      revokedAt: l.revokedAt?.toISOString() ?? null,
      lastAccessedAt: l.lastAccessedAt?.toISOString() ?? null,
      lastAccessIp: l.lastAccessIp,
      accessCount: l.accessCount,
    });
  }

  // 직원별 계약 그룹핑
  const contractsByUser: Record<string, PayrollContract[]> = {};
  for (const c of contracts) {
    (contractsByUser[c.userId] ??= []).push(c);
  }

  // 페이지 머리(PageHeader · 직원 추가 버튼)는 MentorManager 가 그린다 — 추가 다이얼로그 상태를 함께 쓰기 때문
  return (
    <MentorManager mentors={mentors} schedules={schedules} linksByUser={linksByUser} contractsByUser={contractsByUser} currentUserId={session?.user?.id ?? ""} />
  );
}
