// 성과 분석 — 학생 목록 순서. 전체 현황의 「개인별 상세 현황」 표와 개인별 추이의 학생 목록이 같이 쓴다.

// StudentAnalytics(@/actions/analytics) 에서 순서 계산에 쓰는 필드만
type Row = {
  studentName: string;
  grade: string;
  avgImprovement: number | null;
  daysToImprovement: number | null;
  mentoringCount: number;
  studyHours: number;
  subjects: { latestGrade: number | null }[];
};

export type AnalyticsSortKey = "name" | "grade" | "change" | "days" | "mentoring" | "hours";
export type AnalyticsSort = { key: AnalyticsSortKey; dir: "asc" | "desc" } | null;

/** 과목별 최근 등급의 평균(소수 첫째 자리). 성적이 없으면 null */
export function latestAvgGrade(s: Pick<Row, "subjects">): number | null {
  const grades = s.subjects.map((x) => x.latestGrade).filter((g): g is number => g !== null);
  if (grades.length === 0) return null;
  return Math.round((grades.reduce((a, b) => a + b, 0) / grades.length) * 10) / 10;
}

/**
 * 기본 순서 — 평균 등급이 많이 떨어진 학생이 먼저.
 * avgImprovement 는 (처음 등급 − 최근 등급)이라 음수가 떨어진 것이다. 그래서 작은 값부터 놓는다.
 * 변화를 구할 수 없는 학생(시험 1회)은 그 뒤, 성적이 없는 학생은 맨 뒤.
 */
export function compareByDecline(a: Row, b: Row): number {
  const rank = (s: Row) => (s.avgImprovement !== null ? 0 : s.subjects.length > 0 ? 1 : 2);
  return (
    rank(a) - rank(b) ||
    (a.avgImprovement ?? 0) - (b.avgImprovement ?? 0) ||
    a.studentName.localeCompare(b.studentName, "ko")
  );
}

const SORT_VALUE: Record<AnalyticsSortKey, (s: Row) => string | number | null> = {
  name: (s) => s.studentName,
  grade: (s) => s.grade,
  change: (s) => s.avgImprovement,
  days: (s) => s.daysToImprovement,
  mentoring: (s) => s.mentoringCount,
  hours: (s) => s.studyHours,
};

/** 머리글 정렬. sort 가 없으면 기본 순서. 값이 없는 행은 방향과 상관없이 뒤로, 같은 값은 기본 순서대로. */
export function sortAnalyticsRows<T extends Row>(rows: T[], sort: AnalyticsSort): T[] {
  const sorted = [...rows].sort(compareByDecline);
  const value = sort ? SORT_VALUE[sort.key] : undefined; // 저장해 둔 정렬 키가 없어졌으면 기본 순서
  if (!sort || !value) return sorted;
  const sign = sort.dir === "asc" ? 1 : -1;
  return sorted.sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    if (av === null || bv === null) return Number(av === null) - Number(bv === null);
    return sign * (typeof av === "string" ? av.localeCompare(String(bv), "ko") : av - Number(bv));
  });
}
