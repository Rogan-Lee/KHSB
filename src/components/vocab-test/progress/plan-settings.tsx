"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarOff, Layers, Plus, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChip, FormActions, FormField, SearchField, Section, StatusBadge } from "@/components/backoffice/ui";
import { useConfirmDialog } from "@/components/suggestions/use-confirm-dialog";
import {
  addClosedDays,
  assignStudentsToCourse,
  createVocabCourse,
  removeClosedDay,
  setCourseWeekdays,
  setVocabCourseArchived,
  updateVocabCourse,
} from "@/actions/vocab-plan";
import type { VocabExamDirection } from "@/generated/prisma";
import {
  DIRECTION_LABEL,
  WeekdayPicker,
  daysLabel,
  errMsg,
  fmtDay,
  type BookOption,
  type ClosedDayRow,
  type CourseOption,
  type PlanStudent,
} from "./shared";

export function PlanSettings({
  today,
  courses,
  books,
  closedDays,
  students,
}: {
  today: string;
  courses: CourseOption[];
  books: BookOption[];
  closedDays: ClosedDayRow[];
  students: PlanStudent[];
}) {
  const [editing, setEditing] = useState<CourseOption | "new" | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [isPending, startTransition] = useTransition();

  const toggleArchive = (c: CourseOption) =>
    startTransition(async () => {
      try {
        await setVocabCourseArchived(c.id, !c.isArchived);
        toast.success(c.isArchived ? "다시 썼어요" : "보관했어요");
      } catch (e) {
        toast.error(errMsg(e));
      }
    });

  return (
    <div className="flex flex-col gap-x5">
      <Section
        title="반"
        count={courses.filter((c) => !c.isArchived).length}
        description="반마다 단어장·수업 요일·통과 기준을 정해요. 학생별로 따로 바꿀 수도 있어요."
        flush
        className="overflow-hidden"
        actions={
          <>
            <Button variant="secondary" size="sm" disabled={courses.every((c) => c.isArchived)} onClick={() => setAssigning(true)}>
              <UserPlus /> 학생 배정
            </Button>
            <Button size="sm" onClick={() => setEditing("new")} disabled={books.every((b) => b.isArchived)}>
              <Plus /> 반 만들기
            </Button>
          </>
        }
      >
        {courses.length === 0 ? (
          <div className="border-t border-stroke-neutral-muted">
            <EmptyState
              compact
              icon={Layers}
              title="아직 반이 없어요"
              description={books.length === 0 ? "「온라인 시험 › 단어장」에서 단어장부터 만들어 주세요." : "반을 만들고 학생을 배정하면 진도가 시작돼요."}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>반</TableHead>
                  <TableHead>단어장</TableHead>
                  <TableHead>수업 요일</TableHead>
                  <TableHead className="text-right">통과 기준</TableHead>
                  <TableHead className="text-right">문항 수</TableHead>
                  <TableHead className="text-right">학생</TableHead>
                  <TableHead className="w-32" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {courses.map((c) => (
                  <TableRow key={c.id} className={c.isArchived ? "opacity-60" : undefined}>
                    <TableCell className="whitespace-nowrap t4-medium">
                      {c.name}
                      {c.isArchived && <StatusBadge tone="gray" className="ml-x1_5">보관</StatusBadge>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap t3-regular text-fg-neutral-muted">{c.bookName}</TableCell>
                    <TableCell className="whitespace-nowrap t3-regular">
                      {daysLabel(c.days)}
                      {c.upcoming && (
                        <span className="ml-x1 t2-regular text-fg-neutral-subtle">
                          ({fmtDay(c.upcoming.from)}부터 {daysLabel(c.upcoming.days)})
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right t3-regular tabular-nums">
                      일일 {c.dailyPassScore} · 주간 {c.weeklyPassScore}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right t3-regular tabular-nums">
                      {c.dailyQuestions ?? "Day 전체"} · {c.weeklyQuestions}
                    </TableCell>
                    <TableCell className="text-right t3-regular tabular-nums">{c.studentIds.length}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button variant="ghost" size="xs" onClick={() => setEditing(c)}>수정</Button>
                      <Button variant="ghost" size="xs" disabled={isPending} onClick={() => toggleArchive(c)}>
                        {c.isArchived ? "다시 쓰기" : "보관"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>

      <ClosedDays today={today} closedDays={closedDays} />

      {editing && (
        <CourseDialog
          today={today}
          course={editing === "new" ? null : editing}
          books={books}
          onClose={() => setEditing(null)}
        />
      )}
      {assigning && (
        <AssignDialog today={today} courses={courses.filter((c) => !c.isArchived)} students={students} allCourses={courses} onClose={() => setAssigning(false)} />
      )}
    </div>
  );
}

// ─── 반 만들기·수정 ─────────────────────────────────────────────────────

function CourseDialog({
  today,
  course,
  books,
  onClose,
}: {
  today: string;
  course: CourseOption | null;
  books: BookOption[];
  onClose: () => void;
}) {
  const usable = books.filter((b) => !b.isArchived || b.id === course?.bookId);
  const [name, setName] = useState(course?.name ?? "");
  const [bookId, setBookId] = useState(course?.bookId ?? usable[0]?.id ?? "");
  const [days, setDays] = useState<number[]>(course?.days ?? [1, 2, 3, 4, 5]);
  const [daysFrom, setDaysFrom] = useState(today);
  const [daily, setDaily] = useState(String(course?.dailyPassScore ?? 90));
  const [weekly, setWeekly] = useState(String(course?.weeklyPassScore ?? 85));
  const [dailyQ, setDailyQ] = useState(course?.dailyQuestions != null ? String(course.dailyQuestions) : "");
  const [weeklyQ, setWeeklyQ] = useState(String(course?.weeklyQuestions ?? 50));
  const [direction, setDirection] = useState<VocabExamDirection>(course?.direction ?? "EN_TO_KO");
  const [seconds, setSeconds] = useState(String(course?.perQuestionSeconds ?? 10));
  const [isPending, startTransition] = useTransition();
  const book = books.find((b) => b.id === bookId);
  const daysChanged = !!course && days.slice().sort().join() !== course.days.slice().sort().join();

  const submit = () => {
    if (!name.trim()) return toast.error("반 이름을 입력하세요");
    if (!bookId) return toast.error("단어장을 선택하세요");
    if (days.length === 0) return toast.error("수업 요일을 하루 이상 선택하세요");
    const input = {
      name,
      bookId,
      dailyPassScore: Number(daily),
      weeklyPassScore: Number(weekly),
      dailyQuestions: dailyQ.trim() === "" ? null : Number(dailyQ),
      weeklyQuestions: Number(weeklyQ),
      direction,
      perQuestionSeconds: Number(seconds),
    };
    startTransition(async () => {
      try {
        if (course) {
          await updateVocabCourse(course.id, input);
          if (daysChanged) await setCourseWeekdays(course.id, days, daysFrom);
        } else {
          await createVocabCourse({ ...input, weekdays: days });
        }
        toast.success(course ? "저장했어요" : "반을 만들었어요");
        onClose();
      } catch (e) {
        toast.error(errMsg(e));
      }
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{course ? "반 수정" : "반 만들기"}</DialogTitle>
          <DialogDescription>학생은 Day 1부터 수업일마다 1 Day씩, 5 Day마다 주간 점검을 봐요.</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[65dvh] flex-col gap-x4 overflow-y-auto">
          <FormField label="반 이름" htmlFor="course-name" required>
            <Input id="course-name" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} placeholder="예: 워드마스터 정규반" />
          </FormField>
          <FormField label="단어장" required hint={book ? `Day ${book.dayCount}개` : undefined}>
            <Select value={bookId} onValueChange={setBookId}>
              <SelectTrigger><SelectValue placeholder="단어장 선택" /></SelectTrigger>
              <SelectContent>
                {usable.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="수업 요일" required>
            <WeekdayPicker value={days} onChange={setDays} />
          </FormField>
          {daysChanged && (
            <FormField label="요일 적용일" htmlFor="course-days-from" hint="이날부터 바뀌어요. 지난 일정은 그대로예요.">
              <Input id="course-days-from" type="date" value={daysFrom} onChange={(e) => setDaysFrom(e.target.value)} />
            </FormField>
          )}
          <div className="grid grid-cols-2 gap-x3">
            <FormField label="일일 통과 기준(점)" htmlFor="course-daily" required>
              <Input id="course-daily" inputMode="numeric" autoComplete="off" value={daily} onChange={(e) => setDaily(e.target.value)} className="tabular-nums" />
            </FormField>
            <FormField label="주간 통과 기준(점)" htmlFor="course-weekly" required>
              <Input id="course-weekly" inputMode="numeric" autoComplete="off" value={weekly} onChange={(e) => setWeekly(e.target.value)} className="tabular-nums" />
            </FormField>
            <FormField label="일일 문항 수" htmlFor="course-daily-q" hint="비우면 그 Day 단어 전부">
              <Input id="course-daily-q" inputMode="numeric" autoComplete="off" value={dailyQ} onChange={(e) => setDailyQ(e.target.value)} className="tabular-nums" />
            </FormField>
            <FormField label="주간 점검 문항 수" htmlFor="course-weekly-q" required>
              <Input id="course-weekly-q" inputMode="numeric" autoComplete="off" value={weeklyQ} onChange={(e) => setWeeklyQ(e.target.value)} className="tabular-nums" />
            </FormField>
            <FormField label="출제 유형" required>
              <Select value={direction} onValueChange={(v) => setDirection(v as VocabExamDirection)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(DIRECTION_LABEL) as VocabExamDirection[]).map((d) => (
                    <SelectItem key={d} value={d}>{DIRECTION_LABEL[d]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="문항당 제한시간(초)" htmlFor="course-seconds" hint="0 = 무제한">
              <Input id="course-seconds" inputMode="numeric" autoComplete="off" value={seconds} onChange={(e) => setSeconds(e.target.value)} className="tabular-nums" />
            </FormField>
          </div>
          {course && (
            <p className="t3-regular text-fg-neutral-subtle">
              문항 수·유형은 아직 아무도 안 본 Day부터 적용돼요.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button onClick={submit} disabled={isPending}>{course ? "저장" : "만들기"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── 학생 배정 ─────────────────────────────────────────────────────────

function AssignDialog({
  today,
  courses,
  allCourses,
  students,
  onClose,
}: {
  today: string;
  courses: CourseOption[];
  allCourses: CourseOption[];
  students: PlanStudent[];
  onClose: () => void;
}) {
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [startDate, setStartDate] = useState(today);
  const [startDay, setStartDay] = useState("1");
  const [query, setQuery] = useState("");
  const [onlyUnassigned, setOnlyUnassigned] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();
  const courseName = useMemo(() => new Map(allCourses.map((c) => [c.id, c.name])), [allCourses]);

  const visible = students.filter(
    (s) => (!onlyUnassigned || !s.courseId) && (!query.trim() || s.name.includes(query.trim())),
  );
  const allVisibleSelected = visible.length > 0 && visible.every((s) => selected.includes(s.id));
  const toggle = (id: string) => setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const submit = () => {
    if (!courseId) return toast.error("반을 선택하세요");
    if (selected.length === 0) return toast.error("학생을 1명 이상 선택하세요");
    startTransition(async () => {
      try {
        const r = await assignStudentsToCourse(courseId, selected, startDate, Number(startDay) || 1);
        toast.success(`${r.assigned}명을 배정했어요`);
        onClose();
      } catch (e) {
        toast.error(errMsg(e));
      }
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>학생 배정</DialogTitle>
          <DialogDescription>이미 다른 반에 있는 학생을 고르면 이 반·시작일로 바뀌어요.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-x4">
          <FormField label="반" required>
            <Select value={courseId} onValueChange={setCourseId}>
              <SelectTrigger><SelectValue placeholder="반 선택" /></SelectTrigger>
              <SelectContent>
                {courses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} · {c.bookName}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
          <div className="grid grid-cols-2 gap-x3">
            <FormField label="시작일" htmlFor="assign-start" required>
              <Input id="assign-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </FormField>
            <FormField label="시작 Day" htmlFor="assign-day" required hint="이미 앞부분을 공부했다면">
              <Input id="assign-day" inputMode="numeric" autoComplete="off" value={startDay} onChange={(e) => setStartDay(e.target.value)} className="tabular-nums" />
            </FormField>
          </div>
          <div className="flex flex-wrap items-center gap-x2">
            <SearchField value={query} onChange={(e) => setQuery(e.target.value)} placeholder="학생 이름 검색" aria-label="학생 이름 검색" className="sm:w-56" />
            <FilterChip selected={onlyUnassigned} onClick={() => setOnlyUnassigned((v) => !v)}>반 없는 학생만</FilterChip>
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() =>
                setSelected((p) =>
                  allVisibleSelected ? p.filter((id) => !visible.some((s) => s.id === id)) : [...new Set([...p, ...visible.map((s) => s.id)])],
                )
              }
            >
              {allVisibleSelected ? "보이는 학생 해제" : "보이는 학생 모두"}
            </Button>
          </div>
          <div className="max-h-72 divide-y divide-stroke-neutral-muted overflow-y-auto rounded-r3 border border-stroke-neutral-muted">
            {visible.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-x3 px-x4 py-x2_5 hover:bg-bg-layer-default-pressed">
                <Checkbox checked={selected.includes(s.id)} onCheckedChange={() => toggle(s.id)} />
                <span className="w-10 shrink-0 t3-regular tabular-nums text-fg-neutral-subtle">{s.seat ?? "—"}</span>
                <span className="min-w-0 flex-1 truncate t4-medium text-fg-neutral">
                  {s.name}
                  <span className="ml-x1_5 t3-regular text-fg-neutral-subtle">{s.grade}</span>
                </span>
                {s.courseId && <StatusBadge tone="info">{courseName.get(s.courseId) ?? "반 있음"}</StatusBadge>}
              </label>
            ))}
            {visible.length === 0 && <p className="px-x4 py-x6 text-center t4-regular text-fg-neutral-subtle">학생이 없어요</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button onClick={submit} disabled={isPending}>{selected.length}명 배정</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── 학원 휴무일 ───────────────────────────────────────────────────────

function ClosedDays({ today, closedDays }: { today: string; closedDays: ClosedDayRow[] }) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [label, setLabel] = useState("");
  const [isPending, startTransition] = useTransition();
  const { confirm, dialog } = useConfirmDialog();

  const add = () =>
    startTransition(async () => {
      try {
        const r = await addClosedDays(from, to || undefined, label);
        toast.success(`휴무일 ${r.added}일을 넣었어요`);
        setLabel("");
        setTo("");
      } catch (e) {
        toast.error(errMsg(e));
      }
    });

  const remove = async (d: ClosedDayRow) => {
    const ok = await confirm({
      title: `${fmtDay(d.date)} 휴무를 지울까요?`,
      description: "그날이 다시 수업일이 되어 전원 일정이 당겨져요.",
      confirmLabel: "지우기",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      try {
        await removeClosedDay(d.date);
        toast.success("지웠어요");
      } catch (e) {
        toast.error(errMsg(e));
      }
    });
  };

  return (
    <Section
      title="학원 휴무일"
      count={closedDays.length}
      description="휴무일은 모든 학생의 수업일에서 빠지고, 그날 볼 Day는 다음 수업일로 밀려요."
    >
      <div className="flex flex-col gap-x4">
        <div className="flex flex-wrap items-end gap-x3">
          <FormField label="날짜" htmlFor="closed-from" className="w-40">
            <Input id="closed-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </FormField>
          <FormField label="끝나는 날 (선택)" htmlFor="closed-to" className="w-40">
            <Input id="closed-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </FormField>
          <FormField label="이름 (선택)" htmlFor="closed-label" className="min-w-40 flex-1">
            <Input id="closed-label" value={label} maxLength={50} onChange={(e) => setLabel(e.target.value)} placeholder="예: 추석 연휴" />
          </FormField>
          <FormActions className="pt-0">
            <Button onClick={add} disabled={isPending || !from}>넣기</Button>
          </FormActions>
        </div>
        {closedDays.length === 0 ? (
          <EmptyState compact icon={CalendarOff} title="등록한 휴무일이 없어요" />
        ) : (
          <ul className="flex flex-wrap gap-x2">
            {closedDays.map((d) => (
              <li
                key={d.date}
                className={
                  d.date < today
                    ? "inline-flex items-center gap-x1_5 rounded-full bg-bg-layer-fill px-x3 py-x1 t3-regular text-fg-neutral-subtle"
                    : "inline-flex items-center gap-x1_5 rounded-full bg-bg-layer-fill px-x3 py-x1 t3-medium text-fg-neutral"
                }
              >
                <span className="tabular-nums">{fmtDay(d.date)}</span>
                {d.label && <span className="text-fg-neutral-subtle">{d.label}</span>}
                <button
                  type="button"
                  onClick={() => remove(d)}
                  disabled={isPending}
                  aria-label={`${fmtDay(d.date)} 휴무 지우기`}
                  className="text-fg-neutral-subtle hover:text-fg-critical"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {dialog}
    </Section>
  );
}
