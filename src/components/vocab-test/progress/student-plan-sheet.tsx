"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarX, ClipboardList, FileQuestion } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, FormActions, FormField, Skeleton, StatusBadge } from "@/components/backoffice/ui";
import { useConfirmDialog } from "@/components/suggestions/use-confirm-dialog";
import { getVocabAttemptDetail } from "@/actions/vocab-online";
import { decideVocabDeferralAction } from "@/actions/vocab-deferral-approvals";
import {
  assignStudentsToCourse,
  deleteDeferral,
  getStudentPlanForStaff,
  registerDeferralForStudent,
  removeStudentFromPlan,
  setStudentWeekdays,
  updateStudentPlan,
} from "@/actions/vocab-plan";
import type { StudentVocabPlanView } from "@/lib/vocab-plan-core";
import { weekdaysOn } from "@/lib/vocab-plan";
import { cn } from "@/lib/utils";
import { AttemptDetailPane, type AttemptRow } from "../vocab-results-board";
import {
  DEFERRAL_STATUS,
  EXTRA_STATUS,
  ITEM_STATUS,
  REQUESTED_BY,
  WeekdayPicker,
  daysLabel,
  errMsg,
  fmtDay,
  fmtPct,
  fmtScore,
  type CourseOption,
} from "./shared";

/** 앞으로 일정은 이만큼만 먼저 보여 준다 */
const UPCOMING_PREVIEW_DAYS = 7;

export function StudentPlanSheet({
  student,
  courses,
  onClose,
}: {
  student: { id: string; name: string; grade: string } | null;
  courses: CourseOption[];
  onClose: () => void;
}) {
  return (
    <Sheet open={!!student} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-3xl">
        {/* 학생이 바뀌면 key 로 새로 그려 이전 학생 값이 남지 않게 */}
        {student && <SheetBody key={student.id} student={student} courses={courses} />}
      </SheetContent>
    </Sheet>
  );
}

function SheetBody({
  student,
  courses,
}: {
  student: { id: string; name: string; grade: string };
  courses: CourseOption[];
}) {
  const [view, setView] = useState<StudentVocabPlanView | null>(null);

  const reload = useCallback(async () => {
    try {
      setView(await getStudentPlanForStaff(student.id));
    } catch (e) {
      toast.error(errMsg(e, "불러오지 못했어요"));
    }
  }, [student.id]);

  useEffect(() => {
    let cancelled = false;
    getStudentPlanForStaff(student.id)
      .then((v) => !cancelled && setView(v))
      .catch((e) => !cancelled && toast.error(errMsg(e, "불러오지 못했어요")));
    return () => {
      cancelled = true;
    };
  }, [student.id]);

  const plan = view?.plan ?? null;
  const s = plan?.summary;

  return (
    <>
        <SheetHeader className="shrink-0 border-b border-stroke-neutral-muted px-x6 pb-x5 pt-x6 pr-x14">
          <SheetTitle>
            {student?.name}
            <span className="ml-x1_5 t4-regular text-fg-neutral-subtle">{student?.grade}</span>
          </SheetTitle>
          <SheetDescription className="tabular-nums">
            {plan
              ? `${plan.courseName} · ${plan.bookName} · ${fmtDay(plan.startDate)} 시작`
              : view
                ? "진도 대상이 아니에요"
                : "불러오는 중"}
          </SheetDescription>
          {s && (
            <dl className="mt-x3 grid grid-cols-3 gap-x2 sm:grid-cols-6">
              <Mini label="현재 Day" value={s.currentDay ? `${s.currentDay}/${s.totalDays}` : "완료"} />
              <Mini label="진도율" value={fmtPct(s.progressRate)} />
              <Mini label="밀린 과제" value={String(view!.overdueCount)} warn={view!.overdueCount > 0} />
              <Mini label="재시험" value={String(view!.openRetakeCount)} warn={view!.openRetakeCount > 0} />
              <Mini label="7일 응시율" value={fmtPct(s.rate7d)} />
              <Mini label="평균 점수" value={fmtScore(s.avgScore)} />
            </dl>
          )}
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-x6 py-x5">
          {!view ? (
            <div className="flex flex-col gap-x3" aria-label="불러오는 중">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : (
            <Tabs defaultValue={plan ? "timeline" : "settings"}>
              <TabsList variant="segment">
                <TabsTrigger value="timeline">진도</TabsTrigger>
                <TabsTrigger value="extras">
                  추가 과제
                  {view.extras.length > 0 && <span className="tabular-nums text-fg-neutral-subtle">{view.extras.length}</span>}
                </TabsTrigger>
                <TabsTrigger value="deferrals">
                  연기
                  {view.deferrals.length > 0 && (
                    <span className="tabular-nums text-fg-neutral-subtle">{view.deferrals.length}</span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="settings">설정</TabsTrigger>
              </TabsList>
              <TabsContent value="timeline" className="mt-x4">
                <Timeline view={view} />
              </TabsContent>
              <TabsContent value="extras" className="mt-x4">
                <Extras view={view} />
              </TabsContent>
              <TabsContent value="deferrals" className="mt-x4">
                <Deferrals view={view} student={student} onChanged={reload} />
              </TabsContent>
              <TabsContent value="settings" className="mt-x4">
                <PlanSettings view={view} studentId={student.id} courses={courses} onChanged={reload} />
              </TabsContent>
            </Tabs>
          )}
        </div>
    </>
  );
}

function Mini({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-r3 bg-bg-layer-fill px-x3 py-x2">
      <dt className="t2-regular text-fg-neutral-subtle">{label}</dt>
      <dd className={cn("t5-bold tabular-nums", warn ? "text-fg-warning" : "text-fg-neutral")}>{value}</dd>
    </div>
  );
}

// ─── 진도 타임라인 ──────────────────────────────────────────────────────

function Timeline({ view }: { view: StudentVocabPlanView }) {
  const [showAll, setShowAll] = useState(false);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const plan = view.plan;
  if (!plan) {
    return (
      <EmptyState compact icon={ClipboardList} title="진도 대상이 아니에요" description="「설정」에서 반과 시작일을 정하면 진도가 시작돼요." />
    );
  }
  const limit = new Date(Date.parse(`${view.today}T00:00:00Z`) + UPCOMING_PREVIEW_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const items = showAll ? plan.items : plan.items.filter((i) => i.dueDate <= limit);
  const hidden = plan.items.length - items.length;

  return (
    <div className="flex flex-col gap-x3">
      <div className="overflow-x-auto rounded-r3 border border-stroke-neutral-muted">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>시험</TableHead>
              <TableHead className="w-24">예정일</TableHead>
              <TableHead className="w-24">응시일</TableHead>
              <TableHead className="w-24 text-right">점수</TableHead>
              <TableHead className="w-20">상태</TableHead>
              <TableHead>비고</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((i) => {
              const meta = ITEM_STATUS[i.status];
              const notes = [
                i.lateDays > 0 ? `지연 ${i.lateDays}일` : null,
                i.retakeRounds > 0 ? `재시험 ${i.retakeRounds}회` : null,
                i.openAttemptId && !i.takenOn ? "응시 중" : null,
              ].filter(Boolean);
              return (
                <TableRow
                  key={i.key}
                  className={cn(i.dueDate === view.today && "bg-bg-layer-fill")}
                >
                  <TableCell className="whitespace-nowrap">
                    {i.rootAttemptId && i.takenOn ? (
                      <button
                        type="button"
                        onClick={() => setAttemptId(i.rootAttemptId)}
                        className="t4-medium text-fg-neutral underline-offset-2 hover:underline"
                      >
                        {i.title}
                      </button>
                    ) : (
                      <span className={cn("t4-medium", i.kind === "WEEKLY" ? "text-fg-brand" : "text-fg-neutral")}>{i.title}</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap t3-regular tabular-nums text-fg-neutral-muted">{fmtDay(i.dueDate)}</TableCell>
                  <TableCell className="whitespace-nowrap t3-regular tabular-nums text-fg-neutral-muted">{fmtDay(i.takenOn)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right t3-regular tabular-nums">
                    {i.firstScore == null
                      ? "—"
                      : i.latestScore != null && i.latestScore !== i.firstScore && i.retakeRounds > 0
                        ? `${fmtScore(i.firstScore)} → ${fmtScore(i.latestScore)}`
                        : fmtScore(i.firstScore)}
                    <span className="ml-x1 t2-regular text-fg-placeholder">/{i.passScore}</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap t3-regular text-fg-neutral-subtle">{notes.join(" · ") || ""}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {hidden > 0 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowAll(true)}>
          앞으로 일정 {hidden}개 더 보기
        </Button>
      )}
      <p className="t3-regular text-fg-neutral-subtle">
        점수는 첫 응시 → 최신 재시험이에요. 시험 이름을 누르면 첫 응시 답안을 볼 수 있어요.
      </p>
      <AttemptDialog attemptId={attemptId} onClose={() => setAttemptId(null)} />
    </div>
  );
}

/**
 * 응시 답안 보기 — 결과 탭의 AttemptDetailPane 재사용 (정오답 수정 포함).
 * ponytail: 머리줄용으로 한 번, 패널이 문항용으로 한 번 더 읽는다(문항 수십 개라 작음)
 */
function AttemptDialog({ attemptId, onClose }: { attemptId: string | null; onClose: () => void }) {
  return (
    <Dialog open={!!attemptId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[80dvh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">응시 답안</DialogTitle>
        {attemptId && <AttemptLoader key={attemptId} attemptId={attemptId} />}
      </DialogContent>
    </Dialog>
  );
}

function AttemptLoader({ attemptId }: { attemptId: string }) {
  const [row, setRow] = useState<AttemptRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    getVocabAttemptDetail(attemptId)
      .then((d) => {
        if (cancelled || !d) return;
        setRow({
          id: d.id,
          token: d.token,
          status: d.status,
          score: d.score,
          correctCount: d.correctCount,
          totalQuestions: d.totalQuestions,
          submittedAt: d.submittedAt ? new Date(d.submittedAt).toISOString() : null,
          student: d.student,
        });
      })
      .catch((e) => !cancelled && toast.error(errMsg(e, "불러오지 못했어요")));
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  return row ? (
    <AttemptDetailPane attempt={row} />
  ) : (
    <div className="flex flex-col gap-x3 p-x5" aria-label="불러오는 중">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

// ─── 추가 과제 ─────────────────────────────────────────────────────────

function Extras({ view }: { view: StudentVocabPlanView }) {
  const [attemptId, setAttemptId] = useState<string | null>(null);
  if (view.extras.length === 0) {
    return <EmptyState compact icon={FileQuestion} title="추가 과제가 없어요" description="「온라인 시험」 탭에서 낸 시험이 여기 보여요." />;
  }
  return (
    <div className="overflow-x-auto rounded-r3 border border-stroke-neutral-muted">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>시험</TableHead>
            <TableHead className="w-24">마감</TableHead>
            <TableHead className="w-24 text-right">점수</TableHead>
            <TableHead className="w-20">상태</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.extras.map((e) => {
            const meta = EXTRA_STATUS[e.status];
            return (
              <TableRow key={e.attemptId}>
                <TableCell>
                  <button
                    type="button"
                    onClick={() => setAttemptId(e.attemptId)}
                    className="text-left t4-medium text-fg-neutral underline-offset-2 hover:underline"
                  >
                    {e.title}
                  </button>
                  {e.retakeRounds > 0 && <span className="ml-x1_5 t2-regular text-fg-neutral-subtle">재시험 {e.retakeRounds}회</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap t3-regular tabular-nums text-fg-neutral-muted">{fmtDay(e.dueDate)}</TableCell>
                <TableCell className="whitespace-nowrap text-right t3-regular tabular-nums">
                  {e.firstScore == null
                    ? "—"
                    : e.latestScore != null && e.latestScore !== e.firstScore
                      ? `${fmtScore(e.firstScore)} → ${fmtScore(e.latestScore)}`
                      : fmtScore(e.firstScore)}
                  {e.passScore != null && <span className="ml-x1 t2-regular text-fg-placeholder">/{e.passScore}</span>}
                </TableCell>
                <TableCell>
                  <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <AttemptDialog attemptId={attemptId} onClose={() => setAttemptId(null)} />
    </div>
  );
}

// ─── 사유 연기 ─────────────────────────────────────────────────────────

function Deferrals({
  view,
  student,
  onChanged,
}: {
  view: StudentVocabPlanView;
  student: { id: string };
  onChanged: () => void;
}) {
  const [from, setFrom] = useState(view.today);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();
  const { confirm, dialog } = useConfirmDialog();

  const run = (fn: () => Promise<unknown>, ok: string) =>
    startTransition(async () => {
      try {
        await fn();
        toast.success(ok);
        onChanged();
      } catch (e) {
        toast.error(errMsg(e));
      }
    });

  const submit = () => {
    if (!reason.trim()) return toast.error("사유를 입력하세요");
    run(async () => {
      await registerDeferralForStudent(student.id, from, to || from, reason);
      setReason("");
      setTo("");
    }, "사유 결시로 등록했어요");
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: "연기를 지울까요?",
      description: "승인된 연기를 지우면 이후 일정이 원래대로 당겨져요.",
      confirmLabel: "지우기",
      destructive: true,
    });
    if (ok) run(() => deleteDeferral(id), "지웠어요");
  };

  return (
    <div className="flex flex-col gap-x5">
      {view.plan && (
        <div className="flex flex-col gap-x3 rounded-r3 bg-bg-layer-fill p-x4">
          <p className="t4-bold text-fg-neutral">사유 결시 등록</p>
          <div className="grid grid-cols-2 gap-x3">
            <FormField label="시작일" htmlFor="defer-from" required>
              <Input id="defer-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </FormField>
            <FormField label="끝나는 날" htmlFor="defer-to" hint="하루면 비워 두세요">
              <Input id="defer-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </FormField>
          </div>
          <FormField label="사유" htmlFor="defer-reason" required>
            <Textarea id="defer-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 병원 진료, 가족 행사" />
          </FormField>
          <FormActions>
            <span className="mr-auto t3-regular text-fg-neutral-subtle">지난 날짜는 3일 전까지 등록돼요. 등록하면 바로 승인되고 그날부터 일정이 하루씩 밀려요.</span>
            <Button onClick={submit} disabled={isPending}>등록</Button>
          </FormActions>
        </div>
      )}

      {view.deferrals.length === 0 ? (
        <EmptyState compact icon={CalendarX} title="연기 이력이 없어요" />
      ) : (
        <ul className="divide-y divide-stroke-neutral-muted rounded-r3 border border-stroke-neutral-muted">
          {view.deferrals.map((d) => {
            const meta = DEFERRAL_STATUS[d.status];
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-x3 px-x4 py-x3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x1_5 t4-medium tabular-nums text-fg-neutral">
                    {fmtDay(d.fromDate)}
                    {d.toDate !== d.fromDate && <> ~ {fmtDay(d.toDate)}</>}
                    <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                  </p>
                  <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">
                    {d.reason} · {REQUESTED_BY[d.requestedBy] ?? d.requestedBy}
                    {d.requesterName ? ` ${d.requesterName}` : ""}
                    {d.decidedByName && d.requestedBy !== "STAFF" ? ` · 처리 ${d.decidedByName}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 gap-x1_5">
                  {d.status === "PENDING" && (
                    <>
                      <Button size="xs" disabled={isPending} onClick={() => run(() => decideVocabDeferralAction(d.id, "approve"), "승인했어요")}>승인</Button>
                      <Button size="xs" variant="secondary" disabled={isPending} onClick={() => run(() => decideVocabDeferralAction(d.id, "reject"), "거절했어요")}>거절</Button>
                    </>
                  )}
                  {d.status !== "REJECTED" && (
                    <Button size="xs" variant="ghost" className="text-fg-critical" disabled={isPending} onClick={() => remove(d.id)}>
                      지우기
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {dialog}
    </div>
  );
}

// ─── 학생별 진도 설정 ───────────────────────────────────────────────────

function PlanSettings({
  view,
  studentId,
  courses,
  onChanged,
}: {
  view: StudentVocabPlanView;
  studentId: string;
  courses: CourseOption[];
  onChanged: () => void;
}) {
  const plan = view.plan;
  const activeCourses = courses.filter((c) => !c.isArchived);
  const [courseId, setCourseId] = useState(plan?.courseId ?? activeCourses[0]?.id ?? "");
  const course = courses.find((c) => c.id === courseId) ?? null;
  const [startDate, setStartDate] = useState(plan?.startDate ?? view.today);
  const [startDay, setStartDay] = useState(String(plan?.startDay ?? 1));
  const [daily, setDaily] = useState(String(plan?.thresholds.daily ?? course?.dailyPassScore ?? 90));
  const [weekly, setWeekly] = useState(String(plan?.thresholds.weekly ?? course?.weeklyPassScore ?? 85));
  const currentDays = useMemo(() => (plan ? weekdaysOn(plan.weekdayRules, view.today) : course?.days ?? []), [plan, view.today, course]);
  const [custom, setCustom] = useState(plan?.customWeekdays ?? false);
  const [days, setDays] = useState<number[]>(currentDays);
  const [effectiveFrom, setEffectiveFrom] = useState(view.today);
  const [isPending, startTransition] = useTransition();
  const { confirm, dialog } = useConfirmDialog();

  const run = (fn: () => Promise<unknown>, ok: string) =>
    startTransition(async () => {
      try {
        await fn();
        toast.success(ok);
        onChanged();
      } catch (e) {
        toast.error(errMsg(e));
      }
    });

  if (activeCourses.length === 0 && !plan) {
    return <EmptyState compact icon={ClipboardList} title="먼저 반을 만들어 주세요" description="진도 관리의 「설정」에서 반을 만들 수 있어요." />;
  }

  const savePlan = () => {
    const d = daily.trim() === "" ? null : Number(daily);
    const w = weekly.trim() === "" ? null : Number(weekly);
    run(async () => {
      if (!plan) {
        // 진도 대상이 아니면 반 배정부터 (반 기본 통과 기준)
        await assignStudentsToCourse(courseId, [studentId], startDate, Number(startDay) || 1);
        return;
      }
      await updateStudentPlan(studentId, {
        courseId,
        startDate,
        startDay: Number(startDay) || 1,
        // 반 기본값과 같으면 개별 값을 지워 반 설정을 따르게
        dailyPassScore: d == null || d === course?.dailyPassScore ? null : d,
        weeklyPassScore: w == null || w === course?.weeklyPassScore ? null : w,
      });
    }, plan ? "저장했어요" : "진도를 시작했어요");
  };

  const saveDays = () =>
    run(() => setStudentWeekdays(studentId, custom ? days : null, effectiveFrom), "수업 요일을 바꿨어요");

  const remove = async () => {
    const ok = await confirm({
      title: "진도에서 뺄까요?",
      description: "응시 기록은 남고, 진도 목록과 학생 앱의 진도 시험에서 빠져요.",
      confirmLabel: "빼기",
      destructive: true,
    });
    if (ok) run(() => removeStudentFromPlan(studentId), "진도에서 뺐어요");
  };

  return (
    <div className="flex flex-col gap-x5">
      <div className="flex flex-col gap-x4">
        <FormField label="반" required>
          <Select value={courseId} onValueChange={setCourseId}>
            <SelectTrigger><SelectValue placeholder="반 선택" /></SelectTrigger>
            <SelectContent>
              {activeCourses.map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.name} · {c.bookName}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <div className="grid grid-cols-2 gap-x3">
          <FormField label="시작일" htmlFor="plan-start" required hint="이날부터 첫 수업일에 시작 Day를 봐요">
            <Input id="plan-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </FormField>
          <FormField label="시작 Day" htmlFor="plan-start-day" required>
            <Input id="plan-start-day" inputMode="numeric" autoComplete="off" value={startDay} onChange={(e) => setStartDay(e.target.value)} className="tabular-nums" />
          </FormField>
        </div>
        {plan && (
          <div className="grid grid-cols-2 gap-x3">
            <FormField label="일일 통과 기준" htmlFor="plan-daily" hint={`반 기본 ${course?.dailyPassScore ?? "—"}점`}>
              <Input id="plan-daily" inputMode="numeric" autoComplete="off" value={daily} onChange={(e) => setDaily(e.target.value)} className="tabular-nums" />
            </FormField>
            <FormField label="주간 통과 기준" htmlFor="plan-weekly" hint={`반 기본 ${course?.weeklyPassScore ?? "—"}점`}>
              <Input id="plan-weekly" inputMode="numeric" autoComplete="off" value={weekly} onChange={(e) => setWeekly(e.target.value)} className="tabular-nums" />
            </FormField>
          </div>
        )}
        <FormActions>
          {plan && (
            <span className="mr-auto t3-regular text-fg-neutral-subtle">시작일·시작 Day를 바꾸면 지난 일정도 다시 계산돼요.</span>
          )}
          <Button onClick={savePlan} disabled={isPending || !courseId}>{plan ? "저장" : "진도 시작"}</Button>
        </FormActions>
      </div>

      {plan && (
        <div className="flex flex-col gap-x3 rounded-r3 bg-bg-layer-fill p-x4">
          <p className="t4-bold text-fg-neutral">
            수업 요일 <span className="t3-regular text-fg-neutral-subtle">지금 {daysLabel(currentDays)}</span>
          </p>
          <label className="flex cursor-pointer items-center gap-x2_5 t4-regular text-fg-neutral">
            <Checkbox checked={custom} onCheckedChange={(c) => setCustom(!!c)} />
            이 학생만 다른 요일
          </label>
          {custom && <WeekdayPicker value={days} onChange={setDays} />}
          <FormField label="적용일" htmlFor="plan-days-from" hint="이날부터 바뀌어요. 지난 일정은 그대로예요.">
            <Input id="plan-days-from" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="sm:w-48" />
          </FormField>
          <FormActions>
            <Button variant="secondary" onClick={saveDays} disabled={isPending || (custom && days.length === 0)}>요일 저장</Button>
          </FormActions>
        </div>
      )}

      {plan && (
        <div className="flex justify-end">
          <Button variant="ghost" className="text-fg-critical" disabled={isPending} onClick={remove}>진도에서 빼기</Button>
        </div>
      )}
      {dialog}
    </div>
  );
}
