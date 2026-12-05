import { describe, expect, it } from "vitest";

import { periodsFor } from "@/lib/class-periods";

import { periodNow } from "../../../apps/mobile/src/features/student-home/period";

const weekday = periodsFor("2026-11-13"); // 금 — 16:00~24:00, 8교시
const vacation = periodsFor("2026-11-14"); // 토 — 09:00~24:00, 9교시 (점심·저녁 70분)

describe("학생 홈 — 지금 교시", () => {
  it("첫 교시 전에는 첫 교시와 시작까지 남은 분", () => {
    expect(periodNow(weekday, "15:40")).toEqual({ kind: "before", next: weekday[0], minutes: 20 });
    expect(periodNow(vacation, "00:10")).toMatchObject({ kind: "before", minutes: 530 });
  });

  it("교시 중에는 쉬는 시간(교시 끝)까지 남은 분과 진행률", () => {
    expect(periodNow(weekday, "16:00")).toEqual({
      kind: "class",
      period: weekday[0],
      minutes: 50,
      progress: 0,
      last: false,
      mealNext: false,
    });
    expect(periodNow(weekday, "17:27")).toMatchObject({ kind: "class", minutes: 23, progress: 27 / 50 });
    expect(periodNow(weekday, "17:27")).toHaveProperty("period.no", 2);
    expect(periodNow(weekday, "17:49")).toMatchObject({ kind: "class", minutes: 1 });
  });

  it("교시가 끝난 시각부터 쉬는 시간 — 다음 교시와 시작까지 남은 분", () => {
    expect(periodNow(weekday, "17:50")).toEqual({ kind: "break", next: weekday[2], minutes: 10, meal: false });
    expect(periodNow(weekday, "17:54")).toMatchObject({ kind: "break", minutes: 6 });
    expect(periodNow(weekday, "18:00")).toMatchObject({ kind: "class", minutes: 50 });
  });

  it("공백이 30분 이상이면 식사 시간", () => {
    expect(periodNow(vacation, "12:10")).toEqual({ kind: "break", next: vacation[2], minutes: 70, meal: true });
    expect(periodNow(vacation, "19:00")).toMatchObject({ kind: "break", minutes: 20, meal: true });
    expect(periodNow(vacation, "10:35")).toMatchObject({ kind: "break", minutes: 5, meal: false });
    // 식사 직전 교시는 끝나면 식사 시간, 마지막 교시는 아니다
    expect(periodNow(vacation, "11:00")).toMatchObject({ kind: "class", mealNext: true, last: false });
    expect(periodNow(vacation, "09:30")).toMatchObject({ kind: "class", mealNext: false });
    expect(periodNow(vacation, "23:30")).toMatchObject({ kind: "class", mealNext: false });
  });

  it("마지막 교시는 24:00 까지, 교시표가 없으면 끝", () => {
    expect(periodNow(weekday, "23:00")).toMatchObject({ kind: "class", minutes: 60, progress: 0, last: true });
    expect(periodNow(weekday, "23:59")).toMatchObject({ kind: "class", minutes: 1, last: true });
    expect(periodNow(vacation, "23:30")).toMatchObject({ kind: "class", minutes: 30, last: true });
    expect(periodNow([{ no: 1, start: "16:00", end: "16:50" }], "16:50")).toEqual({ kind: "done" });
    expect(periodNow([], "12:00")).toEqual({ kind: "done" });
  });
});
