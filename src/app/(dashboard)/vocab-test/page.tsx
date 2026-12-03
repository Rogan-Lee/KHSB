export const revalidate = 30;

import Link from "next/link";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isStaff } from "@/lib/roles";
import { PartyPopper } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, SearchField, Section, StatusBadge } from "@/components/backoffice/ui";
import { VocabTestBoard } from "@/components/vocab-test/vocab-test-board";
import { VocabOnlinePanel } from "@/components/vocab-test/vocab-online-panel";
import { NOT_DEMO, offlineStudentWhere } from "@/lib/student-filters";
import { VocabProgressPanel } from "@/components/vocab-test/progress/progress-panel";
import { getVocabProgressBoard, todayKey } from "@/lib/vocab-plan-core";
import { DEFAULT_WEEKDAY_RULES, addDays, dateFromKey, dateKeyOf, parseWeekdayRules, weekdaysOn } from "@/lib/vocab-plan";
import { matchesSearch } from "@/lib/utils";

export default async function VocabTestPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/sign-in");
  if (!isStaff(session.user.role)) redirect("/");
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 50) ?? "";

  const today = todayKey();
  const [
    studentsRaw, enrollments, scores, books, unitRows, exams, rosterStudents,
    progressBoard, courseRows, closedRows, planEnrollments, pendingDeferrals,
  ] =
    await Promise.all([
      // 화면이 읽는 필드만 select (egress 절감)
      prisma.student.findMany({
        where: offlineStudentWhere({ status: "ACTIVE" }),
        select: { id: true, name: true, grade: true, school: true, seat: true },
      }),
      prisma.vocabTestEnrollment.findMany({
        where: { isActive: true },
        select: {
          studentId: true,
          isActive: true,
          reason: true,
          student: { select: { id: true, name: true, grade: true, school: true, seat: true, vocabTestDate: true } },
        },
      }),
      prisma.vocabTestScore.findMany({
        select: {
          id: true,
          testDate: true,
          totalWords: true,
          correctWords: true,
          score: true,
          notes: true,
          student: { select: { id: true, name: true, grade: true } },
        },
        orderBy: { testDate: "desc" },
        take: 200,
      }),
      prisma.vocabBook.findMany({
        orderBy: [{ isArchived: "asc" }, { updatedAt: "desc" }],
        select: {
          id: true, name: true, description: true, isArchived: true, updatedAt: true,
          _count: { select: { entries: true } },
        },
      }),
      prisma.vocabBookEntry.groupBy({ by: ["bookId", "unit"], _count: { _all: true } }),
      // examsForClient 가 쓰는 필드만 — entryIds(문항 id 배열)·응시 UA 등 제외 (egress 절감)
      // 선생님이 낸 시험만 — 진도 시험(DAILY·WEEKLY)과 그 재시험은 「진도 관리」 탭에서 본다
      prisma.vocabExam.findMany({
        where: { kind: "EXTRA" },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          title: true,
          direction: true,
          questionCount: true,
          perQuestionSeconds: true,
          createdAt: true,
          retakeOfId: true,
          book: { select: { name: true } },
          attempts: {
            orderBy: { assignedAt: "asc" },
            select: {
              id: true,
              token: true,
              status: true,
              score: true,
              correctCount: true,
              totalQuestions: true,
              submittedAt: true,
              student: { select: { id: true, name: true, grade: true } },
            },
          },
        },
      }),
      prisma.student.findMany({
        where: { ...NOT_DEMO, status: "ACTIVE" },
        orderBy: [{ isOnlineManaged: "desc" }, { grade: "asc" }, { name: "asc" }],
        select: { id: true, name: true, grade: true, school: true, isOnlineManaged: true },
      }),
      getVocabProgressBoard(today),
      prisma.vocabCourse.findMany({
        orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
        select: {
          id: true, name: true, bookId: true, weekdayRules: true, dailyPassScore: true, weeklyPassScore: true,
          dailyQuestions: true, weeklyQuestions: true, direction: true, perQuestionSeconds: true, isArchived: true,
          book: { select: { name: true } },
          enrollments: { where: { isActive: true, student: { status: "ACTIVE" } }, select: { studentId: true } },
        },
      }),
      // 지난 휴무일은 한 달치만 (참고용)
      prisma.vocabClosedDay.findMany({
        where: { date: { gte: dateFromKey(addDays(today, -30)) } },
        orderBy: { date: "asc" },
        select: { date: true, label: true },
      }),
      prisma.vocabTestEnrollment.findMany({
        where: { isActive: true, courseId: { not: null } },
        select: { studentId: true, courseId: true, startDate: true },
      }),
      prisma.vocabDeferral.count({ where: { status: "PENDING" } }),
    ]);

  const students = [...studentsRaw].sort((a, b) => {
    const na = a.seat && /^\d+$/.test(a.seat) ? parseInt(a.seat, 10) : Number.MAX_SAFE_INTEGER;
    const nb = b.seat && /^\d+$/.test(b.seat) ? parseInt(b.seat, 10) : Number.MAX_SAFE_INTEGER;
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name, "ko");
  });

  // 단어장별 unit 목록 (null/빈 unit 은 제외)
  const unitsByBook: Record<string, { unit: string; count: number }[]> = {};
  for (const row of unitRows) {
    if (!row.unit) continue;
    (unitsByBook[row.bookId] ??= []).push({ unit: row.unit, count: row._count._all });
  }
  for (const k of Object.keys(unitsByBook)) {
    unitsByBook[k].sort((a, b) => a.unit.localeCompare(b.unit, "ko", { numeric: true }));
  }

  // 이번 주(직전 화요일 기준) 영단어 시험 미응시자 — 등록 학생 중 vocabTestDate 가 이번 주가 아닌 학생
  const lastTuesday = (() => {
    const now = new Date();
    const day = now.getDay();
    const daysBack = day === 0 ? 5 : day === 1 ? 6 : day - 2;
    const t = new Date(now);
    t.setDate(now.getDate() - daysBack);
    t.setHours(0, 0, 0, 0);
    return t;
  })();
  const noShows = enrollments
    .filter((e) => !(e.student.vocabTestDate && new Date(e.student.vocabTestDate) >= lastTuesday))
    .map((e) => e.student)
    .sort((a, b) => {
      const na = a.seat && /^\d+$/.test(a.seat) ? parseInt(a.seat, 10) : Number.MAX_SAFE_INTEGER;
      const nb = b.seat && /^\d+$/.test(b.seat) ? parseInt(b.seat, 10) : Number.MAX_SAFE_INTEGER;
      return na !== nb ? na - nb : a.name.localeCompare(b.name, "ko");
    });
  // ponytail: noShows 는 계산값이라 메모리에서 거름 (enrollments 는 오프라인 탭과 공유)
  const noShowRows = q ? noShows.filter((s) => matchesSearch(q, s.name, s.grade)) : noShows;

  const booksForClient = books.map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description,
    isArchived: b.isArchived,
    entryCount: b._count.entries,
    units: unitsByBook[b.id] ?? [],
  }));

  const coursesForClient = courseRows.map((c) => {
    const rules = parseWeekdayRules(c.weekdayRules) ?? DEFAULT_WEEKDAY_RULES;
    const next = rules.find((r) => r.from > today) ?? null;
    return {
      id: c.id,
      name: c.name,
      bookId: c.bookId,
      bookName: c.book.name,
      days: weekdaysOn(rules, today),
      upcoming: next ? { from: next.from, days: next.days } : null,
      dailyPassScore: c.dailyPassScore,
      weeklyPassScore: c.weeklyPassScore,
      dailyQuestions: c.dailyQuestions,
      weeklyQuestions: c.weeklyQuestions,
      direction: c.direction,
      perQuestionSeconds: c.perQuestionSeconds,
      isArchived: c.isArchived,
      studentIds: c.enrollments.map((e) => e.studentId),
    };
  });
  const planByStudent = new Map(planEnrollments.map((e) => [e.studentId, e]));
  const planStudents = students.map((s) => ({
    id: s.id,
    name: s.name,
    grade: s.grade,
    seat: s.seat,
    courseId: planByStudent.get(s.id)?.courseId ?? null,
    startDate: planByStudent.get(s.id)?.startDate ? dateKeyOf(planByStudent.get(s.id)!.startDate!) : null,
  }));

  const examsForClient = exams.map((e) => ({
    id: e.id,
    title: e.title,
    bookName: e.book.name,
    direction: e.direction,
    questionCount: e.questionCount,
    perQuestionSeconds: e.perQuestionSeconds,
    createdAt: e.createdAt.toISOString(),
    isRetake: !!e.retakeOfId,
    attempts: e.attempts.map((a) => ({
      id: a.id,
      token: a.token,
      status: a.status,
      score: a.score,
      correctCount: a.correctCount,
      totalQuestions: a.totalQuestions,
      submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
      student: a.student,
    })),
  }));

  return (
    <>
      <PageHeader
        title="영단어 시험"
        description="온라인 시험 출제·응시 결과와 오프라인 종이시험 성적을 함께 관리해요."
      />
      <Tabs defaultValue={sp.tab === "progress" ? "progress" : sp.tab === "noshow" || q ? "noshow" : "online"}>
        <TabsList>
          <TabsTrigger value="online">온라인 시험</TabsTrigger>
          <TabsTrigger value="offline">오프라인 성적</TabsTrigger>
          <TabsTrigger value="noshow">
            미응시 현황
            {noShows.length > 0 && (
              <span className="t4-bold tabular-nums text-fg-warning">{noShows.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="progress">
            진도 관리
            {progressBoard.todayStats.missed > 0 && (
              <span className="t4-bold tabular-nums text-fg-warning">{progressBoard.todayStats.missed}</span>
            )}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="online" className="mt-x6">
          <VocabOnlinePanel
            books={booksForClient}
            exams={examsForClient}
            students={rosterStudents}
            courses={coursesForClient
              .filter((c) => !c.isArchived && c.studentIds.length > 0)
              .map((c) => ({ id: c.id, name: c.name, studentIds: c.studentIds }))}
            canDeleteExam
          />
        </TabsContent>
        <TabsContent value="offline" className="mt-x6">
          <VocabTestBoard students={students} enrollments={enrollments} scores={scores} />
        </TabsContent>
        <TabsContent value="noshow" className="mt-x6">
          <Section
            title="이번 주 영단어 시험 미응시"
            description={`직전 화요일 이후 응시 기록이 없는 대상자예요 · 등록 ${enrollments.length}명 중 ${noShows.length}명`}
            count={noShows.length}
            flush
            className="overflow-hidden"
            actions={
              <>
                <form method="get" role="search" className="contents">
                  <input type="hidden" name="tab" value="noshow" />
                  <SearchField
                    name="q"
                    defaultValue={q}
                    placeholder="이름·학년 검색"
                    aria-label="학생 검색"
                    enterKeyHint="search"
                  />
                </form>
                {q && (
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/vocab-test?tab=noshow">초기화</Link>
                  </Button>
                )}
              </>
            }
          >
            {q && noShows.length > 0 && noShowRows.length === 0 ? (
              <div className="border-t border-stroke-neutral-muted">
                <EmptyState compact title="검색 결과가 없어요" description="다른 이름이나 학년으로 찾아보세요." />
              </div>
            ) : noShows.length === 0 ? (
              <div className="border-t border-stroke-neutral-muted">
                <EmptyState
                  compact
                  icon={PartyPopper}
                  title="이번 주 미응시자가 없어요"
                  description="등록된 대상자가 모두 시험을 봤어요."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-20">좌석</TableHead>
                    <TableHead>이름</TableHead>
                    <TableHead>학년</TableHead>
                    <TableHead>학교</TableHead>
                    <TableHead className="w-24 text-right">상태</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {noShowRows.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="tabular-nums text-fg-neutral-subtle">{s.seat ?? "—"}</TableCell>
                      <TableCell className="t4-medium">{s.name}</TableCell>
                      <TableCell className="text-fg-neutral-muted">{s.grade}</TableCell>
                      <TableCell className="text-fg-neutral-muted">{s.school ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        <StatusBadge tone="warn">미응시</StatusBadge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </TabsContent>
        <TabsContent value="progress" className="mt-x6">
          <VocabProgressPanel
            board={progressBoard}
            courses={coursesForClient}
            books={booksForClient.map((b) => ({ id: b.id, name: b.name, isArchived: b.isArchived, dayCount: b.units.length }))}
            closedDays={closedRows.map((d) => ({ date: dateKeyOf(d.date), label: d.label }))}
            students={planStudents}
            pendingDeferrals={pendingDeferrals}
          />
        </TabsContent>
      </Tabs>
    </>
  );
}
