// 학생 홈 "지금 몇 교시" — 교시표(서버 src/lib/class-periods.ts 가 홈 응답 schedule 로 내려 줌)와
// 지금 시각으로 상태를 정한다. 순수 함수만 (테스트: 루트 src/lib/__tests__/mobile-student-period.test.ts).

export type Period = { no: number; start: string; end: string }; // "HH:MM" KST, 자정은 "24:00"

export type PeriodNow =
  /** 첫 교시 전 — minutes = 첫 교시 시작까지 */
  | { kind: 'before'; next: Period; minutes: number }
  /** 교시 중 — minutes = 이 교시가 끝날 때(쉬는 시간)까지, progress 0~1, last = 마지막 교시, mealNext = 끝나면 식사 시간 */
  | { kind: 'class'; period: Period; minutes: number; progress: number; last: boolean; mealNext: boolean }
  /** 쉬는 시간 — minutes = 다음 교시 시작까지, meal = 긴 공백(점심·저녁) */
  | { kind: 'break'; next: Period; minutes: number; meal: boolean }
  /** 마지막 교시가 끝남 (교시표가 비어 있을 때도) */
  | { kind: 'done' };

/** 교시 사이 공백이 이만큼(분) 이상이면 식사 시간 — 방학표의 점심·저녁이 70분, 보통 쉬는 시간은 10분 */
const MEAL_GAP = 30;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * periods 는 시작 시각 순, hhmm 은 KST "HH:MM"(00:00~23:59).
 * 남은 분은 분 단위 시각끼리의 차라 올림과 같다 — 17:49:30 은 "1분", 17:50:00 부터 쉬는 시간.
 */
export function periodNow(periods: Period[], hhmm: string): PeriodNow {
  const now = toMin(hhmm);
  for (let i = 0; i < periods.length; i++) {
    const p = periods[i];
    const start = toMin(p.start);
    const end = toMin(p.end);
    if (now < start) {
      if (i === 0) return { kind: 'before', next: p, minutes: start - now };
      return { kind: 'break', next: p, minutes: start - now, meal: start - toMin(periods[i - 1].end) >= MEAL_GAP };
    }
    if (now < end) {
      return {
        kind: 'class',
        period: p,
        minutes: end - now,
        progress: (now - start) / (end - start),
        last: i === periods.length - 1,
        mealNext: i < periods.length - 1 && toMin(periods[i + 1].start) - end >= MEAL_GAP,
      };
    }
  }
  return { kind: 'done' };
}
