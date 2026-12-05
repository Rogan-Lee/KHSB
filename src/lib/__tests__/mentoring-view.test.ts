import { describe, expect, it } from "vitest";

import {
  isMentoringDue,
  mentoringTiming,
  mentoringViews,
  sortBySchedule,
  summarizeTime,
  summarizeTimeByMentor,
} from "@/lib/mentoring-view";

// 2026-12-05(토) 14:00 KST
const NOW = new Date("2026-12-05T05:00:00Z");

const m = (scheduledAt: string, scheduledTimeStart: string | null = null, status = "SCHEDULED") => ({
  scheduledAt,
  scheduledTimeStart,
  status,
});

describe("mentoringTiming", () => {
  it("scheduledTimeStart 가 있으면 그 시각, 없으면 scheduledAt 의 KST 시각", () => {
    expect(mentoringTiming(m("2026-12-05T00:00:00Z", "16:30"))).toEqual({ dateKey: "2026-12-05", startMin: 990 });
    expect(mentoringTiming(m("2026-12-05T04:20:00Z"))).toEqual({ dateKey: "2026-12-05", startMin: 800 });
  });

  it("날짜는 KST 달력 — UTC 로는 전날이어도 KST 날짜로", () => {
    expect(mentoringTiming(m("2026-12-04T23:30:00Z"))).toEqual({ dateKey: "2026-12-05", startMin: 510 });
  });

  it("날짜만 저장된 건(UTC 자정 · KST 자정)은 시각 없음", () => {
    expect(mentoringTiming(m("2026-12-05T00:00:00Z"))).toEqual({ dateKey: "2026-12-05", startMin: null });
    expect(mentoringTiming(m("2026-12-04T15:00:00Z"))).toEqual({ dateKey: "2026-12-05", startMin: null });
  });
});

describe("mentoringViews", () => {
  it("밀린 기록 = 예정 시각이 지났는데 아직 예정 상태. 완료·취소는 아니다", () => {
    expect(mentoringViews(m("2026-12-05T00:00:00Z", "10:00"), NOW)).toMatchObject({ overdue: true, upcoming: false });
    expect(mentoringViews(m("2026-12-01T03:00:00Z"), NOW)).toMatchObject({ overdue: true, today: false });
    expect(mentoringViews(m("2026-12-05T00:00:00Z", "10:00", "COMPLETED"), NOW)).toMatchObject({
      overdue: false,
      upcoming: false,
      done: true,
    });
    expect(mentoringViews(m("2026-12-01T03:00:00Z", null, "CANCELLED"), NOW)).toMatchObject({
      overdue: false,
      upcoming: false,
      done: false,
    });
  });

  it("아직 시각이 안 지난 예정 건은 예정", () => {
    expect(mentoringViews(m("2026-12-05T00:00:00Z", "16:00"), NOW)).toMatchObject({
      today: true,
      overdue: false,
      upcoming: true,
    });
    expect(mentoringViews(m("2026-12-08T02:00:00Z"), NOW)).toMatchObject({ today: false, upcoming: true });
  });

  it("시각 없이 날짜만 있는 건은 그날이 끝나야 밀린 기록", () => {
    expect(mentoringViews(m("2026-12-05T00:00:00Z"), NOW)).toMatchObject({ today: true, overdue: false, upcoming: true });
    expect(mentoringViews(m("2026-12-04T00:00:00Z"), NOW)).toMatchObject({ today: false, overdue: true });
    expect(isMentoringDue(m("2026-12-05T00:00:00Z"), new Date("2026-12-05T15:00:00Z"))).toBe(true);
  });
});

describe("sortBySchedule", () => {
  const rows = [
    { id: "5일-16시", ...m("2026-12-05T00:00:00Z", "16:00") },
    { id: "6일-시각없음", ...m("2026-12-06T00:00:00Z") },
    { id: "5일-9시30분", ...m("2026-12-05T00:30:00Z") },
    { id: "6일-11시", ...m("2026-12-06T02:00:00Z") },
    { id: "4일-20시", ...m("2026-12-04T11:00:00Z") },
  ];

  it("날짜는 최근부터, 같은 날 안에서는 이른 시각부터, 시각 없는 건은 그날 맨 뒤", () => {
    expect(sortBySchedule(rows).map((r) => r.id)).toEqual([
      "6일-11시",
      "6일-시각없음",
      "5일-9시30분",
      "5일-16시",
      "4일-20시",
    ]);
  });

  it("asc 면 가까운 날부터 — 같은 날 안의 순서는 그대로", () => {
    expect(sortBySchedule(rows, "asc").map((r) => r.id)).toEqual([
      "4일-20시",
      "5일-9시30분",
      "5일-16시",
      "6일-11시",
      "6일-시각없음",
    ]);
  });
});

describe("summarizeTime", () => {
  const row = (mentorName: string, min: number | null, upcoming = false) => ({
    mentorId: mentorName,
    mentorName,
    min,
    upcoming,
  });
  const rows = [
    row("나멘토", 40),
    row("가멘토", 30),
    row("가멘토", 10),
    row("가멘토", null), // 지났는데 시간 없음 → 미기록
    row("가멘토", null, true), // 아직 예정 → 미기록으로 세지 않는다
  ];

  it("아직 하지 않은 예정 건은 미기록에서 빠지고, 평균은 시간이 적힌 건만", () => {
    expect(summarizeTime(rows, 15)).toEqual({
      count: 5,
      totalMin: 80,
      avgMin: 27,
      short: 1,
      unrecorded: 1,
      upcoming: 1,
    });
    expect(summarizeTime([row("가멘토", null, true)], 15).avgMin).toBeNull();
  });

  it("멘토별로 묶어 이름순", () => {
    expect(summarizeTimeByMentor(rows, 15)).toEqual([
      { mentorId: "가멘토", mentorName: "가멘토", count: 4, totalMin: 40, avgMin: 20, short: 1, unrecorded: 1, upcoming: 1 },
      { mentorId: "나멘토", mentorName: "나멘토", count: 1, totalMin: 40, avgMin: 40, short: 0, unrecorded: 0, upcoming: 0 },
    ]);
  });
});
