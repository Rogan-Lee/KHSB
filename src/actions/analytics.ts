"use server";

import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { requireAnyStaff, requireStaff } from "@/lib/roles";
import {
  buildAttendanceTimeStats,
  type AttendanceInterval,
  type AttendanceTimeStats,
} from "@/lib/attendance-stats";
import { computeStudentAnalytics, sumStayMsByStudent } from "@/lib/student-analytics";
import { NOT_DEMO } from "@/lib/student-filters";

export interface SubjectTrend {
  subject: string;
  firstGrade: number | null;
  latestGrade: number | null;
  improvement: number | null; // 양수 = 상승 (등급 낮아짐)
  firstDate: string | null;
  latestDate: string | null;
  firstExamName: string | null;
  latestExamName: string | null;
}

export interface StudentAnalytics {
  studentId: string;
  studentName: string;
  grade: string;
  school: string | null;
  avgImprovement: number | null;     // 과목 평균 등급 상승폭
  daysToImprovement: number | null;  // 첫 시험 → 최근 시험 일수
  mentoringCount: number;            // 완료된 멘토링 수
  studyHours: number;                // 총 재원 시간 (hours)
  subjects: SubjectTrend[];
  /** 최근 4주 주별 재원시간 합계 (getStudentAnalytics 에서만 채움) */
  weeklyStudyHours?: { weekStart: string; hours: number }[];
}

export interface CorrelationPoint {
  studentName: string;
  mentoringCount: number;
  avgImprovement: number;
}

export interface OverallAnalytics {
  students: StudentAnalytics[];
  avgImprovement: number | null;
  avgDaysToImprovement: number | null;
  avgStudyHoursPerMonth: number | null;
  correlationPoints: CorrelationPoint[];
}

export async function getOverallAnalytics(): Promise<OverallAnalytics> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  // 같은 /analytics 페이지의 getAttendanceTimeStats 와 동일 범위 (전 원생 성적·재원시간)
  requireStaff(session.user.role);

  // 계산에 쓰는 필드만 — 멘토링은 개수만(장문 컬럼 제외), 재원 시간은 DB 합산 (egress 절감)
  const students = await prisma.student.findMany({
    where: { ...NOT_DEMO, status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      grade: true,
      school: true,
      examScores: {
        orderBy: { examDate: "asc" },
        select: { subject: true, grade: true, examDate: true, examName: true },
      },
      _count: { select: { mentorings: { where: { status: "COMPLETED" } } } },
    },
  });
  const stayMsByStudent = await sumStayMsByStudent(students.map((s) => s.id));

  const studentAnalytics: StudentAnalytics[] = students.map((s) => {
    // 과목별 성적 추이
    const bySubject = new Map<string, typeof s.examScores>();
    for (const score of s.examScores) {
      if (!score.grade) continue;
      const arr = bySubject.get(score.subject) ?? [];
      arr.push(score);
      bySubject.set(score.subject, arr);
    }

    const subjects: SubjectTrend[] = [];
    for (const [subject, scores] of bySubject.entries()) {
      if (scores.length < 1) continue;
      const first = scores[0];
      const latest = scores[scores.length - 1];
      // 2회 이상이어야 변화 계산 (1회만 있으면 비교 대상 없음)
      const improvement = scores.length >= 2 && first.grade && latest.grade
        ? first.grade - latest.grade  // 양수 = 등급 낮아짐 = 상승
        : null;
      subjects.push({
        subject,
        firstGrade: first.grade ?? null,
        latestGrade: latest.grade ?? null,
        improvement,
        firstDate: new Date(first.examDate).toISOString().split("T")[0],
        latestDate: new Date(latest.examDate).toISOString().split("T")[0],
        firstExamName: first.examName,
        latestExamName: latest.examName,
      });
    }

    // 평균 등급 상승폭
    const improvements = subjects.map((s) => s.improvement).filter((v): v is number => v !== null);
    const avgImprovement = improvements.length > 0
      ? improvements.reduce((a, b) => a + b, 0) / improvements.length
      : null;

    // 첫 시험 → 최근 시험 경과 일수
    const allScores = s.examScores.filter((e) => e.grade);
    const daysToImprovement = allScores.length >= 2
      ? Math.round(
          (new Date(allScores[allScores.length - 1].examDate).getTime() -
            new Date(allScores[0].examDate).getTime()) /
            (1000 * 60 * 60 * 24)
        )
      : null;

    // 총 재원 시간 (완료 기록 중 0 초과 24시간 미만 합)
    const studyHours = (stayMsByStudent.get(s.id) ?? 0) / (1000 * 60 * 60);

    return {
      studentId: s.id,
      studentName: s.name,
      grade: s.grade,
      school: s.school,
      avgImprovement: avgImprovement !== null ? Math.round(avgImprovement * 10) / 10 : null,
      daysToImprovement,
      mentoringCount: s._count.mentorings,
      studyHours: Math.round(studyHours),
      subjects,
    };
  });

  // 전체 평균 계산
  const improved = studentAnalytics.filter((s) => s.avgImprovement !== null);
  const avgImprovement = improved.length > 0
    ? Math.round((improved.reduce((a, b) => a + (b.avgImprovement ?? 0), 0) / improved.length) * 10) / 10
    : null;

  const withDays = studentAnalytics.filter((s) => s.daysToImprovement !== null);
  const avgDaysToImprovement = withDays.length > 0
    ? Math.round(withDays.reduce((a, b) => a + (b.daysToImprovement ?? 0), 0) / withDays.length)
    : null;

  const withHours = studentAnalytics.filter((s) => s.studyHours > 0);
  const avgStudyHoursPerMonth = withHours.length > 0
    ? Math.round((withHours.reduce((a, b) => a + b.studyHours, 0) / withHours.length) * 10) / 10
    : null;

  // 멘토링 횟수 vs 성적 상관관계 데이터
  const correlationPoints: CorrelationPoint[] = studentAnalytics
    .filter((s) => s.avgImprovement !== null)
    .map((s) => ({
      studentName: s.studentName,
      mentoringCount: s.mentoringCount,
      avgImprovement: s.avgImprovement!,
    }));

  return {
    students: studentAnalytics,
    avgImprovement,
    avgDaysToImprovement,
    avgStudyHoursPerMonth,
    correlationPoints,
  };
}

// 토큰 페이지(/r/[token])·모바일 학부모 리포트는 세션이 없으므로 @/lib/student-analytics 의
// computeStudentAnalytics 를 직접 쓴다. 이 서버 액션은 공개 엔드포인트라 직원만 허용.
export async function getStudentAnalytics(studentId: string): Promise<StudentAnalytics | null> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);
  return computeStudentAnalytics(studentId);
}

type DateRange = {
  from: string; // "YYYY-MM-DD"
  to: string;
};

/** 기간 내 등원(재원) 시간 통계 — 일별 평균 추이, 요일별 평균 입실/재원, 학생별 합계 */
export async function getAttendanceTimeStats(range: DateRange): Promise<AttendanceTimeStats> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  return buildAttendanceTimeStats(await loadAttendanceIntervals(range));
}

/**
 * 여러 기간(예: 최근 7일·30일)의 재원 시간 통계를 한 번의 조회로 계산한다.
 * 기간마다 따로 조회하면 겹치는 날짜의 출결 행을 중복으로 가져오므로 전체 범위를 한 번만 읽고 나눈다(egress 절감).
 */
export async function getAttendanceTimeStatsForRanges(ranges: DateRange[]): Promise<AttendanceTimeStats[]> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);
  if (ranges.length === 0) return [];

  // "YYYY-MM-DD" 문자열은 사전순 = 날짜순
  const from = ranges.map((r) => r.from).reduce((a, b) => (b < a ? b : a));
  const to = ranges.map((r) => r.to).reduce((a, b) => (b > a ? b : a));
  const all = await loadAttendanceIntervals({ from, to });
  return ranges.map((r) =>
    buildAttendanceTimeStats(all.filter((i) => i.date >= r.from && i.date <= r.to)),
  );
}

async function loadAttendanceIntervals(range: DateRange): Promise<AttendanceInterval[]> {
  const records = await prisma.attendanceRecord.findMany({
    where: {
      date: { gte: new Date(range.from), lte: new Date(range.to) },
      checkIn: { not: null },
      checkOut: { not: null }, // 완료된 기록만
      student: { status: "ACTIVE" },
    },
    select: {
      studentId: true,
      date: true,
      checkIn: true,
      checkOut: true,
      outStart: true,
      outEnd: true,
      student: { select: { name: true } },
    },
  });

  return records.map((r) => ({
    studentId: r.studentId,
    studentName: r.student.name,
    date: new Date(r.date).toISOString().slice(0, 10),
    checkIn: r.checkIn,
    checkOut: r.checkOut,
    outStart: r.outStart,
    outEnd: r.outEnd,
  }));
}
