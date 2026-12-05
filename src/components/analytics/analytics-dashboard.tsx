"use client";

import { useState, useMemo } from "react";
import { useStickyState } from "@/hooks/use-sticky-state";
import { BarChart3, ChevronLeft, GraduationCap, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pager } from "@/components/ui/pager";
import { SortableHeader } from "@/components/ui/sortable-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  EmptyState,
  ListItem,
  PageHeader,
  SearchField,
  Section,
  Segmented,
  StatCard,
  StatCards,
  StatusBadge,
  type Tone,
} from "@/components/backoffice/ui";
import {
  ImprovementBarChart,
  CorrelationScatter,
  StudyHoursChart,
  SubjectTrendChart,
  SubjectTable,
  DailyStayLineChart,
  WeekdayStayBarChart,
} from "./analytics-charts";
import { cn, matchesSearch } from "@/lib/utils";
import { latestAvgGrade, sortAnalyticsRows, type AnalyticsSort, type AnalyticsSortKey } from "@/lib/analytics-rows";
import type { OverallAnalytics, StudentAnalytics } from "@/actions/analytics";
import type { AttendanceTimeStats } from "@/lib/attendance-stats";

/** 등급 → 상태 톤 (1~2 좋음 · 3~4 정보 · 5~6 주의 · 7~9 위험) */
function gradeTone(g: number): Tone {
  if (g <= 2) return "ok";
  if (g <= 4) return "info";
  if (g <= 6) return "warn";
  return "bad";
}

function GradeBadges({ student, withUnit = false }: { student: StudentAnalytics; withUnit?: boolean }) {
  const latest = student.subjects.filter((s) => s.latestGrade !== null);
  if (latest.length === 0) return <span className="text-fg-placeholder">-</span>;
  return (
    <div className="flex flex-wrap gap-x1">
      {latest.map((sub) => (
        <StatusBadge key={sub.subject} tone={gradeTone(sub.latestGrade!)}>
          {sub.subject} {sub.latestGrade}
          {withUnit && "등급"}
          {withUnit && sub.improvement !== null && sub.improvement !== 0 && (
            <span className={sub.improvement > 0 ? "text-fg-positive" : "text-fg-critical"}>
              {sub.improvement > 0 ? `+${sub.improvement}` : sub.improvement}
            </span>
          )}
        </StatusBadge>
      ))}
    </div>
  );
}

/** 평균 등급 변화 — 양수는 오름(초록), 음수는 떨어짐(빨강) */
function ChangeBadge({ value }: { value: number | null }) {
  if (value === null) return <span className="text-fg-placeholder">-</span>;
  return (
    <StatusBadge tone={value > 0 ? "ok" : value < 0 ? "bad" : "gray"}>
      {value === 0 ? "변화 없음" : `${value > 0 ? "+" : ""}${value}등급`}
    </StatusBadge>
  );
}

const PAGE_SIZE = 50;

function paginate<T>(rows: T[], page: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  return { pageCount, current, visible: rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE) };
}

type TabKey = "overview" | "individual";

export function AnalyticsDashboard({
  data,
  attendanceStats,
}: {
  data: OverallAnalytics;
  attendanceStats: { d7: AttendanceTimeStats; d30: AttendanceTimeStats };
}) {
  const [tab, setTab] = useStickyState<TabKey>("analytics:tab", "overview");
  // 검색어 하나를 「개인별 상세 현황」 표와 개인별 추이의 학생 목록이 같이 쓴다
  const [query, setQuery] = useStickyState("analytics:query", "");
  const [sort, setSort] = useStickyState<AnalyticsSort>("analytics:sort", null);
  const [selectedId, setSelectedId] = useStickyState<string | null>("analytics:student", null);
  const [rangeDays, setRangeDays] = useStickyState<7 | 30>("analytics:range", 30);
  const [tablePage, setTablePage] = useState(0);
  const [listPage, setListPage] = useState(0);

  const stayStats = rangeDays === 7 ? attendanceStats.d7 : attendanceStats.d30;

  const studentsWithScores = useMemo(
    () => data.students.filter((s) => s.subjects.length > 0),
    [data.students]
  );

  const matched = useMemo(
    () => data.students.filter((s) => matchesSearch(query, s.studentName, s.grade)),
    [data.students, query]
  );
  const tableRows = useMemo(() => sortAnalyticsRows(matched, sort), [matched, sort]);
  const table = paginate(tableRows, tablePage);
  // 목록은 머리글이 없으니 늘 기본 순서(많이 떨어진 학생 먼저)
  const listRows = useMemo(
    () => sortAnalyticsRows(matched.filter((s) => s.subjects.length > 0), null),
    [matched]
  );
  const list = paginate(listRows, listPage);

  const selectedStudent = selectedId
    ? data.students.find((s) => s.studentId === selectedId) ?? null
    : null;

  const topImprovers = data.students
    .filter((s) => s.avgImprovement !== null && s.avgImprovement > 0)
    .sort((a, b) => (b.avgImprovement ?? 0) - (a.avgImprovement ?? 0));

  function openIndividual(id: string) {
    setSelectedId(id);
    setTab("individual");
  }

  function changeQuery(value: string) {
    setQuery(value);
    setTablePage(0);
    setListPage(0);
  }

  // useSortableTable 과 같은 순서: 오름차순 → 내림차순 → 기본 순서
  function toggleSort(key: AnalyticsSortKey) {
    setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));
    setTablePage(0);
  }
  const sortProps = { activeKey: sort?.key, dir: sort?.dir, onToggle: toggleSort };

  const searchField = (
    <SearchField
      value={query}
      onChange={(e) => changeQuery(e.target.value)}
      onClear={() => changeQuery("")}
      placeholder="이름·학년 검색"
      aria-label="학생 검색"
      className="sm:w-56"
    />
  );

  return (
    <div>
      <PageHeader title="성과 분석" description="재원생의 성적 추이와 학습 효율을 한눈에 봐요" />

      <div className="flex flex-col gap-x6">
        {/* KPI */}
        <StatCards cols={4}>
          <StatCard
            label="평균 성적 상승"
            value={data.avgImprovement !== null ? `${data.avgImprovement > 0 ? "+" : ""}${data.avgImprovement}` : "—"}
            unit={data.avgImprovement !== null ? "등급" : undefined}
            tone={data.avgImprovement !== null && data.avgImprovement > 0 ? "ok" : "gray"}
            sub={data.avgImprovement !== null ? "재원 기간 평균" : "데이터 없음"}
          />
          <StatCard
            label="평균 상승 소요 기간"
            value={data.avgDaysToImprovement ?? "—"}
            unit={data.avgDaysToImprovement !== null ? "일" : undefined}
            sub={data.avgDaysToImprovement !== null ? "첫 시험 → 최근 시험" : "데이터 없음"}
          />
          <StatCard
            label="평균 총 재원 시간"
            value={data.avgStudyHoursPerMonth ?? "—"}
            unit={data.avgStudyHoursPerMonth !== null ? "시간" : undefined}
            sub={data.avgStudyHoursPerMonth !== null ? "출퇴실 기록 기준" : "데이터 없음"}
          />
          <StatCard
            label="분석 대상 학생"
            value={data.students.length}
            unit="명"
            sub={`성적 등록 ${studentsWithScores.length}명`}
          />
        </StatCards>

        <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
          <TabsList size="lg">
            <TabsTrigger value="overview">전체 현황</TabsTrigger>
            <TabsTrigger value="individual">개인별 추이</TabsTrigger>
          </TabsList>

          {/* 전체 현황 탭 */}
          <TabsContent value="overview" className="flex flex-col gap-x8">
            <div className="grid grid-cols-1 gap-x4 lg:grid-cols-2">
              <Section
                title="학생별 평균 등급 변화"
                description="양수는 등급 상승, 음수는 하락 · 시험 2회 이상 학생만"
              >
                <ImprovementBarChart students={data.students} />
              </Section>

              <Section
                title="멘토링 횟수와 성적 상관관계"
                description="오른쪽 위일수록 멘토링이 많고 성적이 올랐어요 · 점 하나가 학생 1명"
              >
                <CorrelationScatter data={data.correlationPoints} />
              </Section>

              <Section title="학생별 총 재원 시간" description="출입 기록(입실~퇴실) 합산 · 상위 15명">
                <StudyHoursChart students={data.students} />
              </Section>

              <Section title="성적 상승 상위 학생" count={topImprovers.length > 0 ? Math.min(8, topImprovers.length) : undefined} flush>
                {topImprovers.length === 0 ? (
                  <EmptyState
                    compact
                    icon={TrendingUp}
                    title="시험 2회 이상 등록된 학생이 없어요"
                    description="같은 과목 성적이 두 번 이상 쌓이면 상승폭을 계산해요."
                  />
                ) : (
                  <ol className="divide-y divide-stroke-neutral-muted pb-x2">
                    {topImprovers.slice(0, 8).map((s, i) => (
                      <li key={s.studentId}>
                        <button
                          type="button"
                          onClick={() => openIndividual(s.studentId)}
                          className="flex w-full items-center gap-x3 px-x5 py-x3 text-left transition-colors hover:bg-bg-layer-default-pressed"
                        >
                          <span
                            className={cn(
                              "w-x5 shrink-0 text-center t5-bold tabular-nums",
                              i < 3 ? "text-fg-brand" : "text-fg-neutral-subtle"
                            )}
                          >
                            {i + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate t4-medium text-fg-neutral">{s.studentName}</span>
                            <span className="block t3-regular tabular-nums text-fg-neutral-subtle">
                              {s.grade} · 멘토링 {s.mentoringCount}회 · {s.studyHours}시간
                            </span>
                          </span>
                          <span className="shrink-0 t4-bold tabular-nums text-fg-positive">+{s.avgImprovement}등급</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </Section>
            </div>

            {/* 등원 시간 통계 — 기간 토글 + 카드 2개 */}
            <Section
              variant="plain"
              title="등원 시간 통계"
              description="완료된 출퇴실 기록 기준 · 외출 시간은 빼고 계산해요"
              actions={
                <Segmented
                  aria-label="기간"
                  className="w-auto"
                  options={[
                    { value: "7", label: "최근 7일" },
                    { value: "30", label: "최근 30일" },
                  ]}
                  value={String(rangeDays) as "7" | "30"}
                  onChange={(v) => setRangeDays(v === "7" ? 7 : 30)}
                />
              }
            >
              <div className="grid grid-cols-1 gap-x4 lg:grid-cols-2">
                <Section title="일별 평균 재원시간">
                  <DailyStayLineChart data={stayStats.daily} />
                </Section>
                <Section title="요일별 평균 재원시간" description="막대에 마우스를 올리면 평균 입실 시각이 보여요">
                  <WeekdayStayBarChart data={stayStats.weekday} />
                </Section>
              </div>
            </Section>

            {/* 개인별 상세 테이블 — 많이 떨어진 학생 먼저, 머리글 정렬·검색·50명씩 */}
            <Section
              title="개인별 상세 현황"
              count={tableRows.length}
              description="평균 등급이 많이 떨어진 학생부터 보여요. 머리글을 누르면 순서를 바꿀 수 있고, 행을 누르면 개인별 추이로 이동해요."
              actions={data.students.length > 0 ? searchField : undefined}
              flush
            >
              {data.students.length === 0 ? (
                <EmptyState compact icon={BarChart3} title="분석할 학생이 없어요" />
              ) : tableRows.length === 0 ? (
                <EmptyState
                  compact
                  icon={BarChart3}
                  title="검색 결과가 없어요"
                  description="이름이나 학년을 다시 확인해 주세요."
                  className="border-t border-stroke-neutral-muted"
                />
              ) : (
                <div className="border-t border-stroke-neutral-muted">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <SortableHeader sortKey="name" {...sortProps}>이름</SortableHeader>
                        <SortableHeader sortKey="grade" {...sortProps}>학년</SortableHeader>
                        <TableHead>과목별 현재 등급</TableHead>
                        <SortableHeader sortKey="change" {...sortProps} align="right">평균 등급 변화</SortableHeader>
                        <SortableHeader sortKey="days" {...sortProps} align="right">기간</SortableHeader>
                        <SortableHeader sortKey="mentoring" {...sortProps} align="right">멘토링</SortableHeader>
                        <SortableHeader sortKey="hours" {...sortProps} align="right">총 재원</SortableHeader>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {table.visible.map((s) => (
                        <TableRow
                          key={s.studentId}
                          className="cursor-pointer"
                          onClick={() => openIndividual(s.studentId)}
                        >
                          <TableCell className="whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openIndividual(s.studentId);
                              }}
                              className="t4-medium text-fg-neutral hover:underline"
                            >
                              {s.studentName}
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-fg-neutral-muted">{s.grade}</TableCell>
                          <TableCell>
                            <GradeBadges student={s} />
                          </TableCell>
                          <TableCell className="text-right">
                            <ChangeBadge value={s.avgImprovement} />
                          </TableCell>
                          <TableCell className="text-right text-fg-neutral-muted">
                            {s.daysToImprovement !== null ? `${s.daysToImprovement}일` : "-"}
                          </TableCell>
                          <TableCell className="text-right text-fg-neutral-muted">{s.mentoringCount}회</TableCell>
                          <TableCell className="text-right text-fg-neutral-muted">
                            {s.studyHours > 0 ? `${s.studyHours}h` : "-"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <Pager
                    page={table.current}
                    pageCount={table.pageCount}
                    onPage={setTablePage}
                    className="border-t border-stroke-neutral-muted px-x5 py-x3"
                  />
                </div>
              )}
            </Section>
          </TabsContent>

          {/* 개인별 추이 탭 — 고르기 전에는 한 줄 목록, 고르면 그 학생 한 명의 차트·표 */}
          <TabsContent value="individual" className="flex flex-col gap-x4">
            {selectedStudent ? (
              <>
                <div>
                  <Button variant="ghost" size="sm" onClick={() => setSelectedId(null)}>
                    <ChevronLeft />
                    목록으로
                  </Button>
                </div>
                {selectedStudent.subjects.length > 0 ? (
                  <Section
                    title={selectedStudent.studentName}
                    description={[
                      selectedStudent.grade,
                      selectedStudent.school,
                      `멘토링 ${selectedStudent.mentoringCount}회`,
                      selectedStudent.studyHours > 0 ? `재원 ${selectedStudent.studyHours}시간` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  >
                    <div className="flex flex-col gap-x5">
                      <GradeBadges student={selectedStudent} withUnit />
                      <SubjectTrendChart student={selectedStudent} />
                      <SubjectTable student={selectedStudent} />
                    </div>
                  </Section>
                ) : (
                  <Section>
                    <EmptyState
                      icon={GraduationCap}
                      title="등록된 성적이 없어요"
                      description={`${selectedStudent.studentName} 학생은 아직 시험 성적이 없어요.`}
                    />
                  </Section>
                )}
              </>
            ) : studentsWithScores.length === 0 ? (
              <Section>
                <EmptyState
                  icon={GraduationCap}
                  title="등록된 성적이 없어요"
                  description="시험 관리에서 성적을 입력하면 학생별 추이를 볼 수 있어요."
                />
              </Section>
            ) : (
              <Section
                title="성적 등록 학생"
                count={listRows.length}
                description="최근 평균 등급과 첫 시험부터의 변화예요. 많이 떨어진 학생부터 보여요. 학생을 누르면 과목별 추이가 나와요."
                actions={searchField}
                flush
              >
                {listRows.length === 0 ? (
                  <EmptyState
                    compact
                    icon={GraduationCap}
                    title="검색 결과가 없어요"
                    description="이름이나 학년을 다시 확인해 주세요."
                    className="border-t border-stroke-neutral-muted"
                  />
                ) : (
                  <ul className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
                    {list.visible.map((s) => (
                      <li key={s.studentId}>
                        <ListItem
                          onClick={() => setSelectedId(s.studentId)}
                          title={
                            <>
                              {s.studentName}
                              <span className="ml-x1_5 t3-regular text-fg-neutral-subtle">{s.grade}</span>
                            </>
                          }
                          trailing={
                            <>
                              <span className="tabular-nums">평균 {latestAvgGrade(s)}등급</span>
                              <ChangeBadge value={s.avgImprovement} />
                            </>
                          }
                          className="min-h-11"
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <Pager
                  page={list.current}
                  pageCount={list.pageCount}
                  onPage={setListPage}
                  className="border-t border-stroke-neutral-muted px-x5 py-x3"
                />
              </Section>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
