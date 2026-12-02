import type { Prisma } from "@/generated/prisma";

/** 데모 계정 id 접두어 — scripts/seed-review-demo.ts 가 만든다 (스토어 심사용 review-demo-, 고객사 체험용 client-demo-) */
const DEMO_ID_PREFIXES = ["review-demo-", "client-demo-"];

/** 데모 학생·직원·로그인 계정의 id 인지 */
export const isDemoId = (id: string) => DEMO_ID_PREFIXES.some((prefix) => id.startsWith(prefix));

/**
 * 데모 학생·직원을 뺀다. 운영 DB 에 스토어 심사용 데모 계정이 남아 있어야 해서(업데이트마다 재심사),
 * 지우는 대신 실제 운영진이 보는 목록·통계·알림에서 뺀다. 전체를 훑는 Student·User 조회의 where 에 펼쳐 쓴다:
 *   where: { ...NOT_DEMO, status: "ACTIVE" }      다른 모델에서는  student: { ...NOT_DEMO }
 * id 로 집은 조회나 "내 담당"으로 좁힌 조회에는 쓰지 않는다 — 데모 계정 본인 화면은 그대로 보여야 심사가 된다.
 * where 에 이미 NOT 이 있으면 덮어쓰이므로 AND: [NOT_DEMO, …] 로 쓴다.
 */
export const NOT_DEMO = { NOT: DEMO_ID_PREFIXES.map((prefix) => ({ id: { startsWith: prefix } })) };

/**
 * 보는 직원 기준 — 실제 운영진에게는 데모를 숨기고, 데모 직원(심사 계정)에게는 데모만 보여 준다.
 * 심사 계정 비밀번호는 스토어 심사자에게 넘어가 있으므로 실제 학생 기록이 그 계정에 보이면 안 된다.
 */
export const demoWall = (viewerId: string) =>
  isDemoId(viewerId) ? { OR: DEMO_ID_PREFIXES.map((prefix) => ({ id: { startsWith: prefix } })) } : NOT_DEMO;

/** 데모 직원이 실제 학생에 닿으려 하면 true — 호출부에서 "찾을 수 없음"으로 막는다 */
export const crossesDemoWall = (viewerId: string, studentId: string) => isDemoId(viewerId) && !isDemoId(studentId);

/**
 * 오프라인 자습실 학생 필터.
 * 온라인 관리 학생(isOnlineManaged=true)은 자습실 기능(출결·좌석·사진 등)
 * 화면에서 기본 제외. 기존 `{ status: "ACTIVE" }` 쿼리를 이 헬퍼로 치환.
 * 데모 학생(NOT_DEMO)도 뺀다 — 전부 운영진용 자습실 화면이라.
 */
export function offlineStudentWhere(
  extra?: Prisma.StudentWhereInput
): Prisma.StudentWhereInput {
  return {
    isOnlineManaged: false,
    ...NOT_DEMO,
    ...extra,
  };
}

/**
 * 온라인 관리 학생 필터. /online/* 화면 전용.
 */
export function onlineStudentWhere(
  extra?: Prisma.StudentWhereInput
): Prisma.StudentWhereInput {
  return {
    isOnlineManaged: true,
    ...extra,
  };
}

/**
 * "내가 담당하는 학생" 필터 — 온라인 배정(assigned*)과 오프라인 멘토(mentorId)를 통합.
 * 전 직원 대상 기능(수행평가·학생 메시지)에서 비-원장 직원의 담당 범위 스코핑에 사용.
 * 원장/SUPER_ADMIN(전체 접근)은 이 필터 없이 전체 조회:
 *   `isFullAccess(role) ? {} : assignedToMeWhere(userId)`.
 */
export function assignedToMeWhere(userId: string): Prisma.StudentWhereInput {
  return {
    OR: [
      { mentorId: userId }, // 오프라인 자습실 담당 멘토
      { assignedMentorId: userId }, // 온라인 총괄멘토
      { assignedConsultantId: userId }, // 온라인 컨설턴트
      { assignedStaffId: userId }, // 온라인 운영조교
    ],
  };
}
