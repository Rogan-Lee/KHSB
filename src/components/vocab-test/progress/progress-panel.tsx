"use client";

import { useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Layers, UserX, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, FilterChip, SearchField, StatCard, StatCards, StatusBadge, Toolbar } from "@/components/backoffice/ui";
import { useStickyState } from "@/hooks/use-sticky-state";
import type { ProgressBoard, ProgressBoardRow } from "@/lib/vocab-plan-core";
import { cn } from "@/lib/utils";
import { PlanSettings } from "./plan-settings";
import { StudentPlanSheet } from "./student-plan-sheet";
import { fmtPct, fmtScore, type BookOption, type ClosedDayRow, type CourseOption, type PlanStudent } from "./shared";

type SortKey = "seat" | "overdue" | "retake" | "missedToday";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "seat", label: "좌석순" },
  { value: "overdue", label: "밀린 과제 많은 순" },
  { value: "retake", label: "재시험 많은 순" },
  { value: "missedToday", label: "오늘 미응시 먼저" },
];

function seatNum(seat: string | null) {
  return seat && /^\d+$/.test(seat) ? parseInt(seat, 10) : Number.MAX_SAFE_INTEGER;
}

function bySeat(a: ProgressBoardRow, b: ProgressBoardRow) {
  return seatNum(a.seat) - seatNum(b.seat) || a.name.localeCompare(b.name, "ko");
}

const SORT_FN: Record<SortKey, (a: ProgressBoardRow, b: ProgressBoardRow) => number> = {
  seat: bySeat,
  overdue: (a, b) => b.overdue - a.overdue || bySeat(a, b),
  retake: (a, b) => b.openRetakes - a.openRetakes || bySeat(a, b),
  missedToday: (a, b) =>
    Number(b.dueToday && !b.tookToday) - Number(a.dueToday && !a.tookToday) || b.missedStreak - a.missedStreak || bySeat(a, b),
};

export function VocabProgressPanel({
  board,
  courses,
  books,
  closedDays,
  students,
  pendingDeferrals,
}: {
  board: ProgressBoard;
  courses: CourseOption[];
  books: BookOption[];
  closedDays: ClosedDayRow[];
  students: PlanStudent[];
  pendingDeferrals: number;
}) {
  const [sub, setSub] = useStickyState<"board" | "settings">("vocab-progress:sub", "board");
  const [courseFilter, setCourseFilter] = useStickyState<string>("vocab-progress:course", "all");
  const [sort, setSort] = useStickyState<SortKey>("vocab-progress:sort", "seat");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ id: string; name: string; grade: string } | null>(null);

  const activeCourses = courses.filter((c) => !c.isArchived);
  // 보관·삭제된 반이 필터에 남아 있으면 전체로
  const filter = courseFilter === "all" || board.rows.some((r) => r.courseId === courseFilter) ? courseFilter : "all";

  const rows = useMemo(
    () =>
      board.rows
        .filter((r) => filter === "all" || r.courseId === filter)
        .filter((r) => !query.trim() || r.name.includes(query.trim()))
        .sort(SORT_FN[sort] ?? bySeat),
    [board.rows, filter, query, sort],
  );
  const { targets, took, missed } = board.todayStats;
  const courseCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of board.rows) m.set(r.courseId, (m.get(r.courseId) ?? 0) + 1);
    return m;
  }, [board.rows]);

  return (
    <>
      <Tabs value={courses.length === 0 ? "settings" : sub} onValueChange={(v) => setSub(v as "board" | "settings")}>
        <TabsList variant="segment">
          <TabsTrigger value="board" disabled={courses.length === 0}>
            학생 진도
            {board.rows.length > 0 && <span className="tabular-nums text-fg-neutral-subtle">{board.rows.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="settings">반·휴무일</TabsTrigger>
        </TabsList>

        <TabsContent value="board" className="mt-x5 flex flex-col gap-x5">
          <StatCards cols={4}>
            <StatCard label="오늘 시험 대상" value={targets} unit="명" icon={Users} />
            <StatCard label="응시" value={took} unit="명" icon={CheckCircle2} sub={targets ? fmtPct(took / targets) : undefined} />
            <StatCard label="미응시" value={missed} unit="명" icon={UserX} tone={missed > 0 ? "warn" : "gray"} />
            <StatCard
              label="연기 신청 대기"
              value={pendingDeferrals}
              unit="건"
              icon={CalendarClock}
              tone={pendingDeferrals > 0 ? "warn" : "gray"}
              href="/approvals?tab=vocab"
            />
          </StatCards>

          {board.rows.length === 0 ? (
            <div className="rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
              <EmptyState
                icon={Layers}
                title="진도 중인 학생이 없어요"
                description="반을 만들고 학생을 배정하면 진도가 시작돼요."
                action={<Button onClick={() => setSub("settings")}>반·학생 배정하러 가기</Button>}
              />
            </div>
          ) : (
            <div className="rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
              <div className="px-x5 pt-x5">
                <Toolbar>
                  <SearchField value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery("")} placeholder="학생 이름 검색" aria-label="학생 이름 검색" />
                  <FilterChip selected={filter === "all"} count={board.rows.length} onClick={() => setCourseFilter("all")}>
                    전체
                  </FilterChip>
                  {activeCourses
                    .filter((c) => courseCounts.has(c.id))
                    .map((c) => (
                      <FilterChip key={c.id} selected={filter === c.id} count={courseCounts.get(c.id)} onClick={() => setCourseFilter(c.id)}>
                        {c.name}
                      </FilterChip>
                    ))}
                </Toolbar>
                <Toolbar className="mb-x3">
                  {SORTS.map((s) => (
                    <FilterChip key={s.value} selected={sort === s.value} onClick={() => setSort(s.value)}>
                      {s.label}
                    </FilterChip>
                  ))}
                </Toolbar>
              </div>
              <div className="overflow-x-auto border-t border-stroke-neutral-muted">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16">좌석</TableHead>
                      <TableHead>이름</TableHead>
                      <TableHead>반</TableHead>
                      <TableHead className="text-right">현재 Day</TableHead>
                      <TableHead>진도</TableHead>
                      <TableHead className="text-right">진도율</TableHead>
                      <TableHead className="text-right">밀린 과제</TableHead>
                      <TableHead className="text-right">재시험</TableHead>
                      <TableHead className="text-right">7일 응시율</TableHead>
                      <TableHead className="text-right">평균</TableHead>
                      <TableHead className="text-right">오늘</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow
                        key={r.studentId}
                        className="cursor-pointer"
                        onClick={() => setOpen({ id: r.studentId, name: r.name, grade: r.grade })}
                      >
                        <TableCell className="whitespace-nowrap tabular-nums text-fg-neutral-subtle">{r.seat ?? "—"}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <button
                            type="button"
                            className="t4-medium text-fg-neutral underline-offset-2 hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen({ id: r.studentId, name: r.name, grade: r.grade });
                            }}
                          >
                            {r.name}
                          </button>
                          <span className="ml-x1_5 t3-regular text-fg-neutral-subtle">{r.grade}</span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap t3-regular text-fg-neutral-muted">{r.courseName}</TableCell>
                        <TableCell className="whitespace-nowrap text-right t3-regular tabular-nums">
                          {r.currentDay == null ? "완료" : <>{r.currentDay}<span className="text-fg-neutral-subtle">/{r.totalDays}</span></>}
                        </TableCell>
                        <TableCell>
                          <StatusBadge tone={r.pace === "behind" ? "warn" : "ok"}>{r.pace === "behind" ? "뒤처짐" : "정상"}</StatusBadge>
                        </TableCell>
                        <TableCell className="text-right t3-regular tabular-nums">{fmtPct(r.progressRate)}</TableCell>
                        <TableCell className={cn("text-right t3-regular tabular-nums", r.overdue > 0 && "t3-bold text-fg-warning")}>{r.overdue}</TableCell>
                        <TableCell className={cn("text-right t3-regular tabular-nums", r.openRetakes > 0 && "t3-bold text-fg-critical")}>{r.openRetakes}</TableCell>
                        <TableCell className="text-right t3-regular tabular-nums">{fmtPct(r.rate7d)}</TableCell>
                        <TableCell className="text-right t3-regular tabular-nums">{fmtScore(r.avgScore)}</TableCell>
                        <TableCell className="text-right">
                          {!r.dueToday ? (
                            <span className="t3-regular text-fg-placeholder">없음</span>
                          ) : r.tookToday ? (
                            <StatusBadge tone="ok">응시</StatusBadge>
                          ) : (
                            <StatusBadge tone="warn">{r.missedStreak >= 2 ? `${r.missedStreak}일째 미응시` : "미응시"}</StatusBadge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {rows.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={11} className="py-x8 text-center t4-regular text-fg-neutral-subtle">
                          조건에 맞는 학생이 없어요
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="settings" className="mt-x5">
          <PlanSettings today={board.today} courses={courses} books={books} closedDays={closedDays} students={students} />
        </TabsContent>
      </Tabs>

      <StudentPlanSheet student={open} courses={courses} onClose={() => setOpen(null)} />
    </>
  );
}
