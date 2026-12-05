import { describe, expect, it, vi } from "vitest";

// 스토어에 나가 있는 앱(식사 구분을 모름)과 맺은 응답 약속 — 기존 필드는 그대로, 새 필드는 추가만.

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lunchMenu: { findMany: vi.fn(), findFirst: vi.fn(async () => null) },
    lunchChangeRequest: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/auth", () => ({ getAuthIdentity: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import type { LunchStudentState } from "@/lib/lunch-data";
import { toMobileLunchState } from "@/lib/mobile-parent-lunch";
import { getMobileStaffLunch } from "@/lib/mobile-staff-lunch";
import { prisma } from "@/lib/prisma";

const findMenus = prisma.lunchMenu.findMany as unknown as ReturnType<typeof vi.fn>;

const orderItem = (id: string, studentName: string, seat: string | null, paid = true) => ({
  id,
  received: false,
  receivedAt: null,
  order: {
    paidStatus: paid ? "PAID" : "PENDING",
    depositClaimedAt: null,
    memo: null,
    student: { id: `s-${studentName}`, name: studentName, grade: "고3", seat },
  },
});
const lunchRow = { id: "l", meal: "LUNCH", name: "제육덮밥", price: 7000, closed: false, items: [orderItem("i1", "김", "A-01")] };
const dinnerRow = {
  id: "d",
  meal: "DINNER",
  name: "김치찌개",
  price: 7500,
  closed: false,
  items: [orderItem("i3", "박", "B-01", false), orderItem("i2", "김", "A-01")],
};

describe("학부모·학생 앱 도시락 상태", () => {
  it("메뉴·주문 줄에 menuName 을 더하고 석식 name 에만 [석식] 을 붙인다", () => {
    const state: LunchStudentState = {
      menus: [
        { id: "l", date: "2026-12-28", meal: "LUNCH", name: "제육덮밥", price: 7000, locked: false },
        { id: "d", date: "2026-12-28", meal: "DINNER", name: "김치찌개", price: 7500, locked: false },
      ],
      pendingMenuIds: ["l", "d"],
      pendingMemo: "",
      paidMenuIds: [],
      pending: {
        total: 14500,
        depositClaimed: false,
        items: [
          { date: "2026-12-28", meal: "LUNCH", name: "제육덮밥", price: 7000 },
          { date: "2026-12-28", meal: "DINNER", name: "김치찌개", price: 7500 },
        ],
      },
      confirmed: null,
      changeRequests: [],
      bankInfo: null,
      guideText: null,
    };
    const out = toMobileLunchState(state);
    expect(out.menus.map((m) => [m.meal, m.name, m.menuName])).toEqual([
      ["LUNCH", "제육덮밥", "제육덮밥"],
      ["DINNER", "[석식] 김치찌개", "김치찌개"],
    ]);
    expect(out.pending!.items.map((i) => [i.meal, i.name, i.menuName])).toEqual([
      ["LUNCH", "제육덮밥", "제육덮밥"],
      ["DINNER", "[석식] 김치찌개", "김치찌개"],
    ]);
    expect(out.pending!.total).toBe(14500);
    expect(out.confirmed).toBeNull();
    expect(out.pendingMenuIds).toEqual(["l", "d"]);
  });
});

describe("운영진 앱 배부 명단", () => {
  it("meals 는 식사별, 옛 필드(menu·items·summary)는 그날 중식", async () => {
    findMenus.mockResolvedValueOnce([lunchRow, dinnerRow]);
    const res = await getMobileStaffLunch("2026-12-28");
    expect(res.meals.map((m) => m.meal)).toEqual(["LUNCH", "DINNER"]);
    expect(res.menu).toEqual({ id: "l", meal: "LUNCH", name: "제육덮밥", menuName: "제육덮밥", price: 7000, closed: false });
    expect(res.items.map((i) => i.id)).toEqual(["i1"]);
    expect(res.summary).toEqual({ total: 1, received: 0, paid: 1, unpaid: 0 });
    // 석식 명단 — 좌석순, 줄마다 meal
    expect(res.meals[1].menu).toMatchObject({ name: "[석식] 김치찌개", menuName: "김치찌개" });
    expect(res.meals[1].items.map((i) => [i.id, i.meal])).toEqual([
      ["i2", "DINNER"],
      ["i3", "DINNER"],
    ]);
    expect(res.meals[1].summary).toEqual({ total: 2, received: 0, paid: 1, unpaid: 1 });
  });

  it("중식이 없는 날은 옛 필드에 석식이 [석식] 접두로 나온다", async () => {
    findMenus.mockResolvedValueOnce([dinnerRow]);
    const res = await getMobileStaffLunch("2026-12-30");
    expect(res.menu).toMatchObject({ id: "d", meal: "DINNER", name: "[석식] 김치찌개", menuName: "김치찌개" });
    expect(res.items).toHaveLength(2);
    expect(res.meals).toHaveLength(1);
  });

  it("메뉴가 없는 날은 옛 모양 그대로 비어 있다", async () => {
    findMenus.mockResolvedValueOnce([]);
    const res = await getMobileStaffLunch("2026-12-31");
    expect(res).toMatchObject({
      menu: null,
      items: [],
      summary: { total: 0, received: 0, paid: 0, unpaid: 0 },
      meals: [],
    });
  });
});
