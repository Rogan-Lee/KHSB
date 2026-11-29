import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getAuthIdentity: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    parentLink: { findMany: vi.fn() },
    napRequest: { findMany: vi.fn() },
    networkRequest: { findMany: vi.fn() },
  },
}));

import { getAuthIdentity } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

import { GET } from "./route";

const db = vi.mocked(prisma, true);
const get = (studentId: string) =>
  GET(new NextRequest(`http://t/api/mobile/v1/parent/requests?studentId=${studentId}`));

const decidedAt = new Date("2026-11-28T05:00:00Z");

describe("GET /api/mobile/v1/parent/requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthIdentity).mockResolvedValue({ identity: { id: "parent-1" } } as never);
    db.parentLink.findMany.mockResolvedValue([
      { student: { id: "kid-1", name: "자녀", grade: "고2", seat: null } },
    ] as never);
    // DB 목은 select 를 무시하고 전체 행을 돌려준다 — 응답에서 걸러지는지 본다
    db.napRequest.findMany.mockResolvedValue([
      {
        id: "nap-1",
        studentId: "kid-1",
        date: new Date("2026-11-28T00:00:00Z"),
        startTime: "13:30",
        durationMin: 20,
        status: "APPROVED",
        note: "학생메모",
        decidedById: "staff-1",
        decidedByName: "직원이름",
        decidedAt,
        createdAt: decidedAt,
      },
    ] as never);
    db.networkRequest.findMany.mockResolvedValue([
      {
        id: "net-1",
        studentId: "kid-1",
        kind: "DOMAIN_ALLOW",
        target: "ebsi.co.kr",
        startAt: new Date("2026-11-28T06:00:00Z"),
        endAt: new Date("2026-11-28T07:00:00Z"),
        reason: "EBS 강의",
        status: "REJECTED",
        appliedAt: null,
        decidedById: "staff-1",
        decidedByName: "직원이름",
        decidedAt,
        createdAt: decidedAt,
      },
    ] as never);
  });

  it("연결되지 않은 자녀를 물으면 403 — 신청 기록을 조회하지 않는다", async () => {
    const res = await get("kid-other");
    expect(res.status).toBe(403);
    expect(db.napRequest.findMany).not.toHaveBeenCalled();
    expect(db.networkRequest.findMany).not.toHaveBeenCalled();
  });

  it("내 자녀 기록만 조회하고, 학생 메모·사유는 보여 주고 처리 직원은 내려 주지 않는다", async () => {
    const res = await get("kid-1");
    expect(res.status).toBe(200);

    for (const fn of [db.napRequest.findMany, db.networkRequest.findMany]) {
      const args = fn.mock.calls[0][0] as { where: { studentId: string }; select: Record<string, boolean> };
      expect(args.where.studentId).toBe("kid-1");
      expect(Object.keys(args.select)).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^decidedBy/)]),
      );
    }

    const body = await res.json();
    expect(body.naps).toEqual([
      { id: "nap-1", date: "2026-11-28", startTime: "13:30", durationMin: 20, note: "학생메모", status: "APPROVED", decidedAt: decidedAt.toISOString() },
    ]);
    expect(body.network).toEqual([
      {
        id: "net-1",
        kind: "DOMAIN_ALLOW",
        target: "ebsi.co.kr",
        startAt: "2026-11-28T06:00:00.000Z",
        endAt: "2026-11-28T07:00:00.000Z",
        reason: "EBS 강의",
        status: "REJECTED",
        decidedAt: decidedAt.toISOString(),
      },
    ]);
    const raw = JSON.stringify(body);
    for (const secret of ["직원이름", "staff-1"]) expect(raw).not.toContain(secret);
  });
});
