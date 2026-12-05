// 도시락 공용 순수 정의 — 식사 종류·라벨·정렬. 서버·웹(클라이언트 컴포넌트)이 같이 쓴다.
// 값은 DB enum LunchMeal 과 같다 (prisma/schema.prisma).

/** 배열 순서가 곧 정렬 순서 — 같은 날은 중식 → 석식 */
export const LUNCH_MEALS = ["LUNCH", "DINNER"] as const;
export type LunchMeal = (typeof LUNCH_MEALS)[number];

export const LUNCH_MEAL_LABEL: Record<LunchMeal, string> = { LUNCH: "중식", DINNER: "석식" };

export function isLunchMeal(value: unknown): value is LunchMeal {
  return LUNCH_MEALS.includes(value as LunchMeal);
}

/** 날짜("YYYY-MM-DD") → 식사(중식 → 석식) 순 */
export function compareLunchSlot(
  a: { date: string; meal: LunchMeal },
  b: { date: string; meal: LunchMeal },
): number {
  return a.date.localeCompare(b.date) || LUNCH_MEALS.indexOf(a.meal) - LUNCH_MEALS.indexOf(b.meal);
}

/** "중식 3 · 석식 2" — 없는 식사는 뺀다. 줄이 없으면 빈 문자열 */
export function lunchMealCountLabel(rows: { meal: LunchMeal }[]): string {
  return LUNCH_MEALS.map((meal) => ({ meal, n: rows.filter((r) => r.meal === meal).length }))
    .filter(({ n }) => n > 0)
    .map(({ meal, n }) => `${LUNCH_MEAL_LABEL[meal]} ${n}`)
    .join(" · ");
}

/**
 * 옛 앱 호환 — 식사 구분을 아는 앱만 남으면 제거.
 * 스토어에 나가 있는 앱은 `meal` 을 모르고 `name` 만 그린다. 같은 날 두 줄이 구분되도록
 * 석식은 `name` 앞에 "[석식] " 을 붙이고, 원래 메뉴 이름은 `menuName` 으로 따로 준다.
 * 앱용 응답(src/lib/mobile-*-lunch.ts)에서만 쓴다. 웹 응답에는 쓰지 않는다.
 */
export function withLegacyLunchName<T extends { meal: LunchMeal; name: string }>(
  row: T,
): T & { menuName: string } {
  return {
    ...row,
    menuName: row.name,
    name: row.meal === "DINNER" ? `[${LUNCH_MEAL_LABEL.DINNER}] ${row.name}` : row.name,
  };
}

/**
 * 어드민 신청·입금 목록 순서 — 입금했다고 알린 것 → 미입금 → 입금 완료(최근 확인한 것부터).
 * 미입금 두 묶음 안에서는 0 을 돌려 원래 순서(들어온 순)를 지킨다 (Array.prototype.sort 는 안정 정렬).
 */
export function compareLunchOrdersForInbox(
  a: { paidStatus: "PENDING" | "PAID"; depositClaimed: boolean; paidAt: string | null },
  b: { paidStatus: "PENDING" | "PAID"; depositClaimed: boolean; paidAt: string | null },
): number {
  const rank = (o: typeof a) => (o.paidStatus === "PAID" ? 2 : o.depositClaimed ? 0 : 1);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  return a.paidStatus === "PAID" ? (b.paidAt ?? "").localeCompare(a.paidAt ?? "") : 0;
}
