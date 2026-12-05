import { describe, expect, it } from "vitest";

import {
  LUNCH_MEAL_LABEL,
  compareLunchOrdersForInbox,
  compareLunchSlot,
  isLunchMeal,
  lunchMealCountLabel,
  withLegacyLunchName,
  type LunchMeal,
} from "@/lib/lunch-meal";

const slot = (date: string, meal: LunchMeal) => ({ date, meal });

describe("도시락 식사 종류", () => {
  it("라벨은 중식·석식", () => {
    expect(LUNCH_MEAL_LABEL).toEqual({ LUNCH: "중식", DINNER: "석식" });
  });

  it("식사 값만 받아들인다", () => {
    expect(isLunchMeal("LUNCH")).toBe(true);
    expect(isLunchMeal("DINNER")).toBe(true);
    expect(isLunchMeal("BREAKFAST")).toBe(false);
    expect(isLunchMeal(undefined)).toBe(false);
  });

  it("날짜 → 식사(중식 → 석식) 순으로 정렬한다", () => {
    const rows = [
      slot("2026-12-29", "LUNCH"),
      slot("2026-12-28", "DINNER"),
      slot("2026-12-29", "DINNER"),
      slot("2026-12-28", "LUNCH"),
    ];
    expect(rows.sort(compareLunchSlot)).toEqual([
      slot("2026-12-28", "LUNCH"),
      slot("2026-12-28", "DINNER"),
      slot("2026-12-29", "LUNCH"),
      slot("2026-12-29", "DINNER"),
    ]);
  });

  it("식사별 개수 — 없는 식사는 뺀다", () => {
    const rows = [slot("2026-12-28", "DINNER"), slot("2026-12-28", "LUNCH"), slot("2026-12-29", "LUNCH")];
    expect(lunchMealCountLabel(rows)).toBe("중식 2 · 석식 1");
    expect(lunchMealCountLabel([slot("2026-12-28", "DINNER")])).toBe("석식 1");
    expect(lunchMealCountLabel([])).toBe("");
  });
});

describe("옛 앱 호환 이름", () => {
  it("석식만 name 앞에 [석식] 을 붙이고 원래 이름은 menuName 으로 준다", () => {
    expect(withLegacyLunchName({ id: "a", meal: "DINNER", name: "돈까스", price: 7000 })).toEqual({
      id: "a",
      meal: "DINNER",
      name: "[석식] 돈까스",
      menuName: "돈까스",
      price: 7000,
    });
  });

  it("중식은 name 을 그대로 둔다", () => {
    expect(withLegacyLunchName({ meal: "LUNCH", name: "제육덮밥" })).toEqual({
      meal: "LUNCH",
      name: "제육덮밥",
      menuName: "제육덮밥",
    });
  });
});

describe("어드민 신청·입금 목록 순서", () => {
  const order = (id: string, paidStatus: "PENDING" | "PAID", depositClaimed: boolean, paidAt: string | null = null) => ({
    id,
    paidStatus,
    depositClaimed,
    paidAt,
  });

  it("입금했다고 알린 것 → 미입금 → 입금 완료(최근 확인한 것부터)", () => {
    const rows = [
      order("paid-old", "PAID", false, "2026-12-01T00:00:00.000Z"),
      order("unpaid-1", "PENDING", false),
      order("claimed-1", "PENDING", true),
      order("paid-new", "PAID", true, "2026-12-04T00:00:00.000Z"),
      order("unpaid-2", "PENDING", false),
      order("claimed-2", "PENDING", true),
    ];
    expect(rows.sort(compareLunchOrdersForInbox).map((o) => o.id)).toEqual([
      "claimed-1",
      "claimed-2",
      "unpaid-1",
      "unpaid-2",
      "paid-new",
      "paid-old",
    ]);
  });
});
