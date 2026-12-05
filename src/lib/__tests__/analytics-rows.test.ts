import { describe, expect, it } from "vitest";

import { latestAvgGrade, sortAnalyticsRows } from "@/lib/analytics-rows";

const row = (studentName: string, avgImprovement: number | null, latestGrades: number[] = [3], mentoringCount = 0) => ({
  studentName,
  grade: "고2",
  avgImprovement,
  daysToImprovement: null,
  mentoringCount,
  studyHours: 0,
  subjects: latestGrades.map((latestGrade) => ({ latestGrade })),
});

const names = (rows: { studentName: string }[]) => rows.map((r) => r.studentName);

describe("sortAnalyticsRows", () => {
  const rows = [
    row("성적없음", null, []),
    row("오름", 1.5),
    row("한번만", null, [4]),
    row("많이떨어짐", -2),
    row("그대로", 0),
    row("조금떨어짐", -0.5),
  ];

  it("기본 순서 — 많이 떨어진 학생 먼저, 변화를 못 구한 학생 다음, 성적 없는 학생 맨 뒤", () => {
    expect(names(sortAnalyticsRows(rows, null))).toEqual([
      "많이떨어짐",
      "조금떨어짐",
      "그대로",
      "오름",
      "한번만",
      "성적없음",
    ]);
  });

  it("머리글 정렬 — 값이 없는 행은 내림차순에서도 뒤에 남는다", () => {
    expect(names(sortAnalyticsRows(rows, { key: "change", dir: "desc" }))).toEqual([
      "오름",
      "그대로",
      "조금떨어짐",
      "많이떨어짐",
      "한번만",
      "성적없음",
    ]);
  });

  it("값이 같으면 기본 순서를 따르고, 모르는 정렬 키는 기본 순서로 돌린다", () => {
    const tied = [row("나", 1, [3], 2), row("가", -1, [3], 2), row("다", 0, [3], 5)];
    expect(names(sortAnalyticsRows(tied, { key: "mentoring", dir: "asc" }))).toEqual(["가", "나", "다"]);
    expect(names(sortAnalyticsRows(tied, { key: "gone" as never, dir: "asc" }))).toEqual(["가", "다", "나"]);
  });
});

describe("latestAvgGrade", () => {
  it("과목별 최근 등급 평균을 소수 첫째 자리로, 성적이 없으면 null", () => {
    expect(latestAvgGrade(row("a", null, [2, 3, 3]))).toBe(2.7);
    expect(latestAvgGrade(row("b", null, []))).toBeNull();
  });
});
