"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Timer } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Pager } from "@/components/ui/pager";
import { SortableHeader } from "@/components/ui/sortable-header";
import { useSortableTable } from "@/hooks/use-sortable-table";
import { EmptyState, FilterChip, SearchField, Section, StatCard, StatCards, StatusBadge, Toolbar } from "@/components/backoffice/ui";
import { useStickyState } from "@/hooks/use-sticky-state";
import { cn, formatDate, matchesSearch } from "@/lib/utils";
import { summarizeTime, summarizeTimeByMentor, timeState } from "@/lib/mentoring-view";
import { TH_CLASS } from "./mentoring-status";

// ponytail: 15분 하드코딩. 시설별 설정이 필요해지면 상수를 서버 설정으로 옮김.
const SHORT_THRESHOLD_MIN = 15;
const PAGE_SIZE = 30;

type Chip = "all" | "short" | "unrecorded";

export type MentoringTimeRow = {
  id: string;
  studentName: string;
  mentorId: string;
  mentorName: string;
  date: string; // ISO
  start: string | null; // "14:05"
  end: string | null; // "15:10"
  status: string;
  /** 아직 하지 않은 예정 건 — 시간 미기록으로 세지 않는다 */
  upcoming: boolean;
};

/** "HH:MM" 두 개로 진행 분을 계산. 값 없음/형식 오류/종료<시작 이면 null. */
export function durationMinutes(start: string | null, end: string | null): number | null {
  const toMin = (t: string | null) => {
    if (!t) return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  };
  const s = toMin(start);
  const e = toMin(end);
  if (s == null || e == null) return null;
  const diff = e - s;
  return diff > 0 ? diff : null;
}

/** 135 → "2시간 15분" */
function formatMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h === 0 ? `${m}분` : m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

const DASH = <span className="text-fg-placeholder">—</span>;

export function MentoringTimeDashboard({ rows, filters }: { rows: MentoringTimeRow[]; filters?: ReactNode }) {
  const router = useRouter();
  const [storedMentorId, setMentorId] = useStickyState("mentoring-time:mentor", "all");
  const [query, setQuery] = useStickyState("mentoring-time:query", "");
  const [chip, setChip] = useStickyState<Chip>("mentoring-time:chip", "all");

  const mentors = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) map.set(r.mentorId, r.mentorName);
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [rows]);
  // 저장해 둔 멘토가 이 기간 목록에 없으면 전체로 본다
  const mentor = mentors.find((m) => m.id === storedMentorId) ?? null;
  const mentorId = mentor?.id ?? "all";

  // 검색을 반영한 행에 진행 분·상태를 붙여 둔다 — 멘토별 요약, 요약 숫자, 칩, 표가 모두 이 값을 쓴다
  const searched = useMemo(
    () =>
      rows
        .filter((r) => matchesSearch(query, r.studentName))
        .map((r) => {
          const min = durationMinutes(r.start, r.end);
          return { ...r, min, state: timeState({ min, upcoming: r.upcoming }, SHORT_THRESHOLD_MIN) };
        }),
    [rows, query]
  );
  const byMentor = useMemo(() => summarizeTimeByMentor(searched, SHORT_THRESHOLD_MIN), [searched]);
  const inMentor = useMemo(
    () => (mentorId === "all" ? searched : searched.filter((r) => r.mentorId === mentorId)),
    [searched, mentorId]
  );
  const total = useMemo(() => summarizeTime(inMentor, SHORT_THRESHOLD_MIN), [inMentor]);
  const shown = useMemo(() => (chip === "all" ? inMentor : inMentor.filter((r) => r.state === chip)), [inMentor, chip]);

  const { rows: sorted, sort, toggle } = useSortableTable(shown, {
    student: (r) => r.studentName,
    date: (r) => r.date,
    min: (r) => r.min, // null 은 자동으로 뒤로
  });

  // 멘토·검색·칩·정렬이 바뀌면 첫 페이지로
  const viewKey = `${mentorId}|${query}|${chip}|${sort?.key}|${sort?.dir}`;
  const [view, setView] = useState({ key: viewKey, page: 0 });
  if (view.key !== viewKey) setView({ key: viewKey, page: 0 });
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(view.key === viewKey ? view.page : 0, pageCount - 1);
  const visible = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const showMentorCol = mentorId === "all";
  const chips: { value: Chip; label: string; count: number }[] = [
    { value: "all", label: "전체", count: total.count },
    { value: "short", label: `${SHORT_THRESHOLD_MIN}분 미만`, count: total.short },
    { value: "unrecorded", label: "미기록", count: total.unrecorded },
  ];

  function openDetail(id: string) {
    router.push(`/mentoring/${id}`);
  }

  return (
    <div className="flex flex-col gap-x6">
      <Toolbar className="mb-0">
        <Select value={mentorId} onValueChange={setMentorId}>
          <SelectTrigger className="w-44" aria-label="멘토 선택">
            <SelectValue placeholder="멘토 선택" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">전체 멘토</SelectItem>
            {mentors.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filters}
        <SearchField
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery("")}
          placeholder="학생 이름 검색"
          aria-label="학생 검색"
        />
      </Toolbar>

      {/* 요약 스탯 */}
      <StatCards cols={4}>
        <StatCard
          label="총 멘토링"
          value={total.count}
          unit="건"
          sub={total.upcoming > 0 ? `아직 하지 않은 예정 ${total.upcoming}건 포함` : undefined}
        />
        <StatCard
          label="평균 진행 시간"
          value={total.avgMin ?? "—"}
          unit={total.avgMin != null ? "분" : undefined}
        />
        <StatCard
          label={`${SHORT_THRESHOLD_MIN}분 미만`}
          value={total.short}
          unit="건"
          tone={total.short > 0 ? "bad" : "gray"}
          sub="너무 짧게 끝난 세션"
        />
        <StatCard
          label="시간 미기록"
          value={total.unrecorded}
          unit="건"
          tone={total.unrecorded > 0 ? "warn" : "gray"}
          sub="시작·종료 시각이 비어 있어요. 아직 예정인 건은 세지 않아요"
        />
      </StatCards>

      {/* 멘토별 요약 — 줄을 누르면 아래 표가 그 멘토로 걸러진다(위 멘토 선택과 같은 값) */}
      {byMentor.length > 0 && (
        <Section
          title="멘토별 요약"
          description="멘토를 누르면 아래 표에 그 멘토의 멘토링만 보여요. 한 번 더 누르면 전체로 돌아가요"
          flush
          className="overflow-hidden"
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>멘토</TableHead>
                <TableHead className="text-right">건수</TableHead>
                <TableHead className="text-right">총 시간</TableHead>
                <TableHead className="text-right">평균</TableHead>
                <TableHead className="text-right">{SHORT_THRESHOLD_MIN}분 미만</TableHead>
                <TableHead className="text-right">미기록</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byMentor.map((s) => {
                const selected = s.mentorId === mentorId;
                return (
                  <TableRow
                    key={s.mentorId}
                    className="cursor-pointer"
                    data-state={selected ? "selected" : undefined}
                    onClick={() => setMentorId(selected ? "all" : s.mentorId)}
                  >
                    <TableCell className="py-0">
                      {/* 키보드 접근용 버튼 — 클릭은 줄(<tr>)로 전파되어 한 번만 처리된다 */}
                      <button
                        type="button"
                        aria-pressed={selected}
                        className="min-h-11 w-full rounded-r1 text-left t4-bold text-fg-neutral outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus-ring"
                      >
                        {s.mentorName}
                      </button>
                    </TableCell>
                    <TableCell className="text-right">{s.count}건</TableCell>
                    <TableCell className="text-right">{s.totalMin > 0 ? formatMinutes(s.totalMin) : DASH}</TableCell>
                    <TableCell className="text-right">{s.avgMin != null ? `${s.avgMin}분` : DASH}</TableCell>
                    <TableCell className={cn("text-right", s.short > 0 ? "t4-bold text-fg-critical" : "text-fg-neutral-subtle")}>
                      {s.short}건
                    </TableCell>
                    <TableCell className={cn("text-right", s.unrecorded > 0 ? "t4-bold text-fg-warning" : "text-fg-neutral-subtle")}>
                      {s.unrecorded}건
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Section>
      )}

      <Section
        title={mentor ? `${mentor.name} 멘토의 진행 시간` : "멘토링별 진행 시간"}
        actions={
          <div className="flex flex-wrap items-center gap-x2" role="group" aria-label="진행 시간 필터">
            {chips.map((c) => (
              <FilterChip key={c.value} selected={chip === c.value} count={c.count} onClick={() => setChip(c.value)}>
                {c.label}
              </FilterChip>
            ))}
          </div>
        }
        flush
        className="overflow-hidden"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHeader sortKey="student" activeKey={sort?.key} dir={sort?.dir} onToggle={toggle} className={TH_CLASS}>
                학생
              </SortableHeader>
              {showMentorCol && <TableHead>멘토</TableHead>}
              <SortableHeader sortKey="date" activeKey={sort?.key} dir={sort?.dir} onToggle={toggle} className={TH_CLASS}>
                날짜
              </SortableHeader>
              <TableHead>시작</TableHead>
              <TableHead>완료</TableHead>
              <SortableHeader sortKey="min" activeKey={sort?.key} dir={sort?.dir} onToggle={toggle} align="right" className={cn(TH_CLASS, "text-right")}>
                진행 시간
              </SortableHeader>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={showMentorCol ? 6 : 5} className="p-0">
                  {inMentor.length > 0 ? (
                    // 칩으로 걸러 0건 — 기록이 없는 것이 아니라 해당하는 건이 없는 것
                    <EmptyState
                      icon={Timer}
                      title={
                        chip === "short"
                          ? `${SHORT_THRESHOLD_MIN}분 미만으로 끝난 멘토링이 없어요`
                          : "시간이 비어 있는 멘토링이 없어요"
                      }
                      description="‘전체’를 누르면 모든 멘토링이 보여요"
                    />
                  ) : query ? (
                    <EmptyState icon={Timer} title="검색 결과가 없어요" />
                  ) : (
                    <EmptyState
                      icon={Timer}
                      title="기록된 멘토링이 없어요"
                      description="기간이나 멘토를 바꿔 보세요"
                    />
                  )}
                </TableCell>
              </TableRow>
            )}
            {visible.map((r) => (
              <TableRow
                key={r.id}
                className="cursor-pointer"
                tabIndex={0}
                onClick={() => openDetail(r.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") openDetail(r.id);
                }}
              >
                <TableCell className="t4-bold">{r.studentName}</TableCell>
                {showMentorCol && <TableCell className="text-fg-neutral-muted">{r.mentorName}</TableCell>}
                <TableCell className="whitespace-nowrap">{formatDate(r.date)}</TableCell>
                <TableCell>{r.start ?? DASH}</TableCell>
                <TableCell>{r.end ?? DASH}</TableCell>
                <TableCell className="text-right">
                  {r.state === "upcoming" ? (
                    <span className="text-fg-neutral-subtle">예정</span>
                  ) : r.state === "unrecorded" ? (
                    <StatusBadge tone="warn">미기록</StatusBadge>
                  ) : r.state === "short" ? (
                    <StatusBadge tone="bad">
                      <AlertTriangle />
                      {r.min}분
                    </StatusBadge>
                  ) : (
                    <span className="t4-medium">{r.min}분</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager
          page={page}
          pageCount={pageCount}
          onPage={(p) => setView({ key: viewKey, page: p })}
          className="border-t border-stroke-neutral-muted px-x5 py-x3"
        />
      </Section>
    </div>
  );
}
