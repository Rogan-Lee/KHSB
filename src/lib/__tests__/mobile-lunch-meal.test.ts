import { describe, expect, it } from "vitest";

import { withLegacyLunchName } from "@/lib/lunch-meal";

import {
  normalizeLunch,
  savedMealCount,
  staffLunchMeals,
  type LunchMeal,
  type LunchResponse,
} from "../../../apps/mobile/src/features/lunch/adapter";
import {
  compareSlot,
  mealCountLabel,
  menuSpokenLabel,
  slotLabel,
} from "../../../apps/mobile/src/features/lunch/format";

// 앱 도시락 화면 — 서버 응답을 화면용 값으로 바꾸는 변환과 문구.
// 새 서버(식사 구분 있음)와 옛 서버(식사 구분 없음) 응답 둘 다 같은 화면용 모양이 돼야 한다.

const base: Omit<LunchResponse, "menus" | "pending" | "confirmed"> = {
  studentName: "김학생",
  pendingMenuIds: [],
  pendingMemo: "",
  paidMenuIds: [],
  changeRequests: [],
  bankInfo: null,
  guideText: null,
};

describe("normalizeLunch", () => {
  it("새 서버 응답 — 식사와 원래 메뉴 이름을 그대로 쓰고 옛 앱용 name([석식] …)은 버린다", () => {
    // 서버가 실제로 붙이는 모양(withLegacyLunchName)으로 만든다
    const lunch = withLegacyLunchName({ date: "2026-12-28", meal: "LUNCH" as const, name: "제육덮밥", price: 7000 });
    const dinner = withLegacyLunchName({ date: "2026-12-28", meal: "DINNER" as const, name: "김치찌개", price: 7500 });
    expect(dinner.name).toBe("[석식] 김치찌개");

    const data = normalizeLunch({
      ...base,
      menus: [
        { id: "l", locked: false, ...lunch },
        { id: "d", locked: true, ...dinner },
      ],
      pending: { total: 14500, depositClaimed: false, items: [lunch, dinner] },
      confirmed: null,
    });

    expect(data.menus).toEqual([
      { id: "l", date: "2026-12-28", meal: "LUNCH", menuName: "제육덮밥", price: 7000, locked: false },
      { id: "d", date: "2026-12-28", meal: "DINNER", menuName: "김치찌개", price: 7500, locked: true },
    ]);
    expect(data.pending).toEqual({
      total: 14500,
      depositClaimed: false,
      items: [
        { date: "2026-12-28", meal: "LUNCH", menuName: "제육덮밥", price: 7000 },
        { date: "2026-12-28", meal: "DINNER", menuName: "김치찌개", price: 7500 },
      ],
    });
    expect(data.confirmed).toBeNull();
    expect(data.studentName).toBe("김학생");
  });

  it("옛 서버 응답 — 식사가 없으면 중식으로, 메뉴 이름은 name 으로 채운다", () => {
    const data = normalizeLunch({
      ...base,
      menus: [{ id: "m", date: "2026-12-28", name: "제육덮밥", price: 7000, locked: false }],
      pending: null,
      confirmed: {
        total: 7000,
        depositClaimed: false,
        items: [{ date: "2026-12-28", name: "제육덮밥", price: 7000 }],
      },
    });

    expect(data.menus).toEqual([
      { id: "m", date: "2026-12-28", meal: "LUNCH", menuName: "제육덮밥", price: 7000, locked: false },
    ]);
    expect(data.confirmed?.items).toEqual([
      { date: "2026-12-28", meal: "LUNCH", menuName: "제육덮밥", price: 7000 },
    ]);
  });
});

describe("savedMealCount", () => {
  it("새 서버는 도시락 수(mealCount)를, 옛 서버는 신청한 날 수(count)를 쓴다", () => {
    expect(savedMealCount({ count: 1, mealCount: 2 })).toBe(2);
    expect(savedMealCount({ count: 3 })).toBe(3);
    expect(savedMealCount({ count: 0, mealCount: 0 })).toBe(0);
  });
});

describe("staffLunchMeals", () => {
  const summary = { total: 1, received: 0, paid: 1, unpaid: 0 };
  // 서버가 실제로 붙이는 모양(withLegacyLunchName)으로 만든다
  const staffMenu = (id: string, meal: LunchMeal, name: string, price: number, closed: boolean) =>
    withLegacyLunchName({ id, meal, name, price, closed });
  const lunchMenu = staffMenu("l", "LUNCH", "제육덮밥", 7000, false);
  const dinnerMenu = staffMenu("d", "DINNER", "김치찌개", 7500, true);

  it("새 서버 응답 — meals 를 순서 그대로 쓰고 메뉴 이름은 menuName 이다", () => {
    const meals = staffLunchMeals({
      menu: lunchMenu,
      items: [{ id: "i1" }],
      summary,
      meals: [
        { meal: "LUNCH", menu: lunchMenu, items: [{ id: "i1" }], summary },
        { meal: "DINNER", menu: dinnerMenu, items: [{ id: "i2" }, { id: "i3" }], summary },
      ],
    });

    expect(meals.map((m) => [m.meal, m.menu.menuName, m.items.length])).toEqual([
      ["LUNCH", "제육덮밥", 1],
      ["DINNER", "김치찌개", 2],
    ]);
    expect(meals[1].menu).toEqual({ id: "d", meal: "DINNER", menuName: "김치찌개", price: 7500, closed: true });
  });

  it("옛 서버 응답 — meals 가 없으면 그날 명단 하나를 중식으로 본다", () => {
    const meals = staffLunchMeals({
      menu: { id: "m", name: "제육덮밥", price: 7000, closed: false },
      items: [{ id: "i1" }],
      summary,
    });

    expect(meals).toEqual([
      {
        meal: "LUNCH",
        menu: { id: "m", meal: "LUNCH", menuName: "제육덮밥", price: 7000, closed: false },
        items: [{ id: "i1" }],
        summary,
      },
    ]);
  });

  it("메뉴 없는 날은 빈 배열", () => {
    const empty = { total: 0, received: 0, paid: 0, unpaid: 0 };
    expect(staffLunchMeals({ menu: null, items: [], summary: empty })).toEqual([]);
    expect(staffLunchMeals({ menu: null, items: [], summary: empty, meals: [] })).toEqual([]);
  });
});

describe("도시락 문구", () => {
  it("mealCountLabel — 중식 → 석식 순으로 세고 없는 식사는 뺀다", () => {
    expect(mealCountLabel([{ meal: "DINNER" }, { meal: "LUNCH" }])).toBe("중식 1 · 석식 1");
    expect(mealCountLabel([{ meal: "LUNCH" }, { meal: "LUNCH" }])).toBe("중식 2");
    expect(mealCountLabel([{ meal: "DINNER" }])).toBe("석식 1");
    expect(mealCountLabel([])).toBe("");
  });

  it("compareSlot — 날짜 → 식사(중식 → 석식) 순", () => {
    const rows = [
      { date: "2026-12-29", meal: "LUNCH" as const },
      { date: "2026-12-28", meal: "DINNER" as const },
      { date: "2026-12-28", meal: "LUNCH" as const },
    ];
    expect([...rows].sort(compareSlot)).toEqual([
      { date: "2026-12-28", meal: "LUNCH" },
      { date: "2026-12-28", meal: "DINNER" },
      { date: "2026-12-29", meal: "LUNCH" },
    ]);
  });

  it("slotLabel — 내역 줄 제목에 날짜와 식사를 쓴다", () => {
    expect(slotLabel({ date: "2026-12-28", meal: "DINNER" })).toBe("12월 28일 (월) · 석식");
    expect(slotLabel({ date: "2026-12-28", meal: "LUNCH" })).toBe("12월 28일 (월) · 중식");
  });

  it("menuSpokenLabel — 화면 낭독용 문장에 요일·식사·메뉴·가격·상태를 넣는다", () => {
    const menu = { date: "2026-12-28", meal: "DINNER" as const, menuName: "김치찌개", price: 7000 };
    expect(menuSpokenLabel(menu, "선택됨")).toBe("12월 28일 월요일 석식 김치찌개 7,000원, 선택됨");
    expect(menuSpokenLabel(menu, "결제 완료")).toBe("12월 28일 월요일 석식 김치찌개 7,000원, 결제 완료");
    expect(menuSpokenLabel({ ...menu, meal: "LUNCH" })).toBe("12월 28일 월요일 중식 김치찌개 7,000원");
  });
});
