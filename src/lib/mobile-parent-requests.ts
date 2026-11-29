import { prisma } from "@/lib/prisma";
import { todayKST } from "@/lib/utils";

// 학부모 앱 — 자녀의 쪽잠·네트워크 사용 신청 기록 (최근 30일, 최신순).
// 학생이 적은 메모(note)·사유(reason)는 보여 주고(2026-11-29 사용자 결정), 처리한 직원(decidedBy*)은 내려 주지 않는다.
// 행은 select 로 고른 뒤에도 필드를 하나씩 옮겨 담는다 — 컬럼이 늘어도 응답에 새지 않게.

export const PARENT_REQUEST_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
// ponytail: 페이지 없이 상한만 — 쪽잠은 하루 2회라 30일이면 충분. 넘치면 cursor 페이지로
const MAX_ROWS = 100;

export async function getParentRequests(studentId: string) {
  const since = new Date(todayKST().getTime() - PARENT_REQUEST_DAYS * DAY_MS);

  const [naps, network] = await Promise.all([
    prisma.napRequest.findMany({
      where: { studentId, date: { gte: since } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: MAX_ROWS,
      select: { id: true, date: true, startTime: true, durationMin: true, note: true, status: true, decidedAt: true },
    }),
    prisma.networkRequest.findMany({
      where: { studentId, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      select: { id: true, kind: true, target: true, startAt: true, endAt: true, reason: true, status: true, decidedAt: true },
    }),
  ]);

  return {
    days: PARENT_REQUEST_DAYS,
    naps: naps.map((n) => ({
      id: n.id,
      date: n.date.toISOString().slice(0, 10),
      startTime: n.startTime,
      durationMin: n.durationMin,
      note: n.note,
      status: n.status,
      decidedAt: n.decidedAt?.toISOString() ?? null,
    })),
    network: network.map((r) => ({
      id: r.id,
      kind: r.kind,
      target: r.target,
      startAt: r.startAt.toISOString(),
      endAt: r.endAt.toISOString(),
      reason: r.reason,
      status: r.status,
      decidedAt: r.decidedAt?.toISOString() ?? null,
    })),
  };
}
