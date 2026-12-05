import { describe, expect, it } from "vitest";

import { isLunchItemFrozen, isLunchLocked } from "@/lib/lunch-lock";

// 2026-12-14(월) 주의 신청 마감 = 전주 목요일 12/10 23:59 KST
const menuDate = new Date("2026-12-14T00:00:00Z");
const before = new Date("2026-12-10T23:58:00+09:00");
const after = new Date("2026-12-11T00:00:00+09:00");

describe("도시락 신청 줄을 바꿀 수 없는 때", () => {
  it("그 주가 마감되면 바꿀 수 없다", () => {
    expect(isLunchLocked(menuDate, before)).toBe(false);
    expect(isLunchItemFrozen({ date: menuDate, closed: false }, before)).toBe(false);
    expect(isLunchItemFrozen({ date: menuDate, closed: false }, after)).toBe(true);
  });

  it("주 마감 전이라도 운영진이 그 메뉴를 마감했으면 바꿀 수 없다(수정 저장 때 빠지지 않고 보존)", () => {
    expect(isLunchItemFrozen({ date: menuDate, closed: true }, before)).toBe(true);
  });
});
