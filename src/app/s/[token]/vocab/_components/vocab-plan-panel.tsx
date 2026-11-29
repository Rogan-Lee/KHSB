"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlarmClock, CalendarClock, CalendarDays, Clock, RotateCcw, SpellCheck } from "lucide-react";
import { Checkbox } from "seed-design/ui/checkbox";
import { TextField, TextFieldInput, TextFieldTextarea } from "seed-design/ui/text-field";
import { requestMyDeferral, startMyPlanItem, startMyRetake } from "@/actions/vocab-plan-student";
import { BottomSheet } from "@/components/portal/bottom-sheet";
import { openNativePicker } from "@/components/ui/input";
import { Badge, Button, ButtonLink, EmptyState, IconTile, ListRow, Notice, Section } from "@/components/portal/ui";
import { REQUEST_STATUS } from "@/components/portal/status";

// 영단어 진도 — 밀린 과제 · 오늘 · 재시험 (학생 포털). 볼 차례·상태 계산은 서버(src/lib/vocab-plan-core.ts).

export type PlanRow = {
  key: string;
  kind: "DAILY" | "WEEKLY";
  dayFrom: number;
  title: string;
  dueDate: string;
  status: "upcoming" | "today" | "overdue" | "passed" | "retake";
  startable: boolean;
  inProgress: boolean;
  needsReview: boolean;
  reviewLabel: string | null;
  rootAttemptId: string | null;
  latestScore: number | null;
  passScore: number;
  retakeRounds: number;
};

/** 추가 시험(선생님 출제) 중 밀린 것·재시험 */
export type ExtraRow = {
  attemptId: string;
  title: string;
  status: "overdue" | "retake";
  dueDate: string | null;
  /** 밀린 추가 시험의 응시 링크 */
  href: string | null;
  inProgress: boolean;
  latestScore: number | null;
  passScore: number | null;
  retakeRounds: number;
};

export type DeferralRow = {
  id: string;
  fromDate: string;
  toDate: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requestedBy: string;
};

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
function fmtDay(d: string): string {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${WEEKDAY[dow]})`;
}
const fmtScore = (n: number) => Math.round(n * 10) / 10;

export function VocabPlanSections({
  token,
  today: todayDate,
  plan,
  rows,
  extras,
}: {
  token: string;
  /** 서버 기준 오늘 (KST) */
  today: string;
  plan: {
    courseName: string;
    currentDay: number | null;
    totalDays: number;
    progressRate: number | null;
  } | null;
  rows: PlanRow[];
  extras: ExtraRow[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState<PlanRow | null>(null);
  const [reviewed, setReviewed] = useState(false);

  const overdue = rows.filter((r) => r.status === "overdue");
  const overdueExtras = extras.filter((e) => e.status === "overdue");
  const overdueCount = overdue.length + overdueExtras.length;
  const today = rows.filter((r) => r.dueDate === todayDate);
  const retakes = rows.filter((r) => r.status === "retake");
  const retakeExtras = extras.filter((e) => e.status === "retake");
  const next = rows.find((r) => r.status === "upcoming");

  function go(run: () => Promise<{ attemptToken: string }>) {
    startTransition(async () => {
      try {
        const { attemptToken } = await run();
        router.push(`/v/${attemptToken}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "시험을 시작하지 못했어요");
      }
    });
  }

  function start(row: PlanRow) {
    // 이어 보기는 바로. 새로 볼 때 복습 체크가 필요하거나 밀린 게 있는데 오늘 것을 보면 한 번 확인
    const warnOverdue = row.status === "today" && overdueCount > 0;
    if (!row.inProgress && (row.needsReview || warnOverdue)) {
      setReviewed(false);
      setConfirm(row);
      return;
    }
    go(() => startMyPlanItem(token, row.kind, row.dayFrom, false));
  }

  function planRow(r: PlanRow, hint?: string) {
    return (
      <ListRow
        key={r.key}
        leading={
          <IconTile
            icon={r.inProgress ? Clock : r.status === "overdue" ? AlarmClock : SpellCheck}
            tone={r.status === "overdue" ? "warn" : "brand"}
            size={44}
          />
        }
        meta={r.kind === "WEEKLY" ? <Badge size="xs" tone="violet">주간 점검</Badge> : undefined}
        title={<span className="block truncate">{r.title}</span>}
        description={
          <span className="tabular-nums">
            {r.status === "overdue" ? `예정 ${fmtDay(r.dueDate)}` : fmtDay(r.dueDate)}
            {hint ? ` · ${hint}` : ""}
          </span>
        }
        trailing={
          r.status === "passed" ? (
            <Badge tone="ok">통과{r.latestScore != null ? ` ${fmtScore(r.latestScore)}점` : ""}</Badge>
          ) : r.status === "retake" ? (
            <Badge tone="warn">재시험</Badge>
          ) : r.startable ? (
            <Button size="sm" variant={r.inProgress ? "weak" : "primary"} disabled={pending} onClick={() => start(r)}>
              {r.inProgress ? "이어서 풀기" : "시험 보기"}
            </Button>
          ) : (
            <Badge tone="gray">차례 대기</Badge>
          )
        }
        chevron={false}
      />
    );
  }

  return (
    <>
      {plan && (
        <div className="px-x1 pb-x1 pt-x3">
          <p className="t8-bold text-fg-neutral">
            {plan.currentDay ? (
              <>
                지금 <span className="text-fg-brand tabular-nums">Day {plan.currentDay}</span>
                <span className="t5-regular text-fg-neutral-subtle tabular-nums"> / {plan.totalDays}</span>
              </>
            ) : (
              "단어장을 끝까지 봤어요"
            )}
          </p>
          <p className="mt-x1 t4-regular text-fg-neutral-subtle tabular-nums">
            {plan.courseName}
            {plan.progressRate != null ? ` · 진도율 ${Math.round(plan.progressRate * 100)}%` : ""}
          </p>
        </div>
      )}

      {overdueCount > 0 && (
        <Section title="밀린 과제" description="예정일이 지났는데 아직 안 본 시험이에요" flush>
          <div className="px-x5 pb-x2">
            <Notice tone="warn" icon={AlarmClock}>
              밀린 과제가 있어요 — 오래된 것부터 봐 주세요
            </Notice>
          </div>
          {overdue.map((r) => planRow(r, r.startable ? undefined : "앞의 밀린 시험부터 봐 주세요"))}
          {overdueExtras.map((e) => (
            <ListRow
              key={e.attemptId}
              leading={<IconTile icon={AlarmClock} tone="warn" size={44} />}
              meta={<Badge size="xs">추가 과제</Badge>}
              title={<span className="block truncate">{e.title}</span>}
              description={<span className="tabular-nums">{e.dueDate ? `마감 ${fmtDay(e.dueDate)}` : ""}</span>}
              trailing={
                e.href ? (
                  <ButtonLink href={e.href} size="sm" variant={e.inProgress ? "weak" : "primary"}>
                    {e.inProgress ? "이어서 풀기" : "시험 보기"}
                  </ButtonLink>
                ) : undefined
              }
              chevron={false}
            />
          ))}
        </Section>
      )}

      {plan && (
        <Section title="오늘" flush>
          {today.length > 0 ? (
            today.map((r) =>
              planRow(r, r.kind === "WEEKLY" && !r.startable ? "일일 시험을 본 뒤에 볼 수 있어요" : undefined),
            )
          ) : (
            <EmptyState
              icon={CalendarDays}
              className="py-x6"
              title="오늘은 시험이 없어요"
              description={next ? `다음 시험: ${next.title} · ${fmtDay(next.dueDate)}` : undefined}
            />
          )}
        </Section>
      )}

      {retakes.length + retakeExtras.length > 0 && (
        <Section title="재시험" description="틀린 단어만 다시 봐요. 기준 점수를 넘을 때까지 이어져요" flush>
          {retakes.map((r) => (
            <ListRow
              key={r.key}
              leading={<IconTile icon={RotateCcw} tone="warn" size={44} />}
              meta={r.kind === "WEEKLY" ? <Badge size="xs" tone="violet">주간 점검</Badge> : undefined}
              title={<span className="block truncate">{r.title}</span>}
              description={
                <span className="tabular-nums">
                  {r.latestScore != null ? `${fmtScore(r.latestScore)}점` : ""} · 기준 {r.passScore}점
                  {r.retakeRounds > 0 ? ` · 재시험 ${r.retakeRounds}회` : ""}
                </span>
              }
              trailing={
                <Button
                  size="sm"
                  disabled={pending || !r.rootAttemptId}
                  onClick={() => go(() => startMyRetake(token, r.rootAttemptId!))}
                >
                  재시험 보기
                </Button>
              }
              chevron={false}
            />
          ))}
          {retakeExtras.map((e) => (
            <ListRow
              key={e.attemptId}
              leading={<IconTile icon={RotateCcw} tone="warn" size={44} />}
              meta={<Badge size="xs">추가 과제</Badge>}
              title={<span className="block truncate">{e.title}</span>}
              description={
                <span className="tabular-nums">
                  {e.latestScore != null ? `${fmtScore(e.latestScore)}점` : ""}
                  {e.passScore != null ? ` · 기준 ${e.passScore}점` : ""}
                  {e.retakeRounds > 0 ? ` · 재시험 ${e.retakeRounds}회` : ""}
                </span>
              }
              trailing={
                <Button size="sm" disabled={pending} onClick={() => go(() => startMyRetake(token, e.attemptId))}>
                  재시험 보기
                </Button>
              }
              chevron={false}
            />
          ))}
        </Section>
      )}

      <BottomSheet
        open={confirm != null}
        onOpenChange={(o) => {
          if (!o && !pending) setConfirm(null);
        }}
        title={confirm ? `${confirm.title} 시험을 볼까요?` : "시험을 볼까요?"}
        description={
          confirm?.status === "today" && overdueCount > 0
            ? `밀린 과제가 ${overdueCount}개 있어요. 오늘 시험을 본 뒤에 밀린 것도 꼭 봐 주세요.`
            : "한 번 제출한 시험은 다시 볼 수 없어요."
        }
        footer={
          <>
            <Button variant="gray" size="xl" className="flex-1" disabled={pending} onClick={() => setConfirm(null)}>
              취소
            </Button>
            <Button
              size="xl"
              className="flex-1"
              loading={pending}
              disabled={confirm?.needsReview ? !reviewed : false}
              onClick={() => {
                if (!confirm) return;
                const row = confirm;
                go(() => startMyPlanItem(token, row.kind, row.dayFrom, row.needsReview && reviewed));
              }}
            >
              시험 보기
            </Button>
          </>
        }
      >
        {confirm?.needsReview && (
          <Checkbox
            checked={reviewed}
            onCheckedChange={(checked) => setReviewed(checked === true)}
            tone="brand"
            size="large"
            label={`${confirm.reviewLabel ?? "직전 Day"} 복습했어요`}
          />
        )}
      </BottomSheet>
    </>
  );
}

function todayKey(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 영단어 시험 연기 신청 + 내 신청 내역 (진도 대상만) */
export function VocabDeferralSection({ token, deferrals }: { token: string; deferrals: DeferralRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [fromDate, setFromDate] = useState(todayKey());
  const [toDate, setToDate] = useState(todayKey());
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!fromDate) return toast.error("연기할 날짜를 선택해 주세요");
    if (!reason.trim()) return toast.error("사유를 입력해 주세요");
    startTransition(async () => {
      try {
        await requestMyDeferral(token, { fromDate, toDate: toDate || fromDate, reason });
        toast.success("연기 신청이 접수되었어요");
        setOpen(false);
        setReason("");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "신청에 실패했어요");
      }
    });
  }

  return (
    <>
      <Section
        title="시험 연기"
        description="병원·학교 행사처럼 피할 수 없는 날은 미리 신청해 주세요. 승인되면 이후 일정이 함께 밀려요"
        flush
        action={
          <Button size="sm" variant="weak" onClick={() => setOpen(true)}>
            연기 신청
          </Button>
        }
      >
        {deferrals.length === 0 ? (
          <p className="px-x5 pb-x3 t4-regular text-fg-neutral-subtle">아직 신청한 연기가 없어요</p>
        ) : (
          deferrals.map((d) => {
            const status = REQUEST_STATUS[d.status];
            return (
              <ListRow
                key={d.id}
                leading={<IconTile icon={CalendarClock} tone="gray" />}
                title={
                  <span className="tabular-nums">
                    {d.fromDate === d.toDate ? fmtDay(d.fromDate) : `${fmtDay(d.fromDate)} ~ ${fmtDay(d.toDate)}`}
                  </span>
                }
                description={<span className="line-clamp-2 block">{d.reason}</span>}
                trailing={<Badge tone={status.tone}>{d.requestedBy === "STAFF" ? "선생님 등록" : status.label}</Badge>}
              />
            );
          })
        )}
      </Section>

      <BottomSheet
        open={open}
        onOpenChange={(o) => {
          if (!pending) setOpen(o);
        }}
        title="영단어 시험 연기 신청"
        description="지난 날짜는 3일 전까지 신청할 수 있어요. 선생님 승인 후 반영돼요."
        footer={
          <>
            <Button variant="gray" size="xl" className="flex-1" disabled={pending} onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button size="xl" className="flex-1" loading={pending} onClick={submit}>
              신청하기
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-x5">
          <div className="flex items-end gap-x2">
            <TextField size="large" label="시작일" value={fromDate} onValueChange={({ value }) => setFromDate(value)} className="min-w-0 flex-1 tabular-nums">
              <TextFieldInput type="date" onClick={openNativePicker} className="min-w-0 appearance-none [&::-webkit-date-and-time-value]:text-left" />
            </TextField>
            <span className="shrink-0 pb-x3 t5-regular text-fg-neutral-subtle">~</span>
            <TextField size="large" label="끝나는 날" value={toDate} onValueChange={({ value }) => setToDate(value)} className="min-w-0 flex-1 tabular-nums">
              <TextFieldInput type="date" onClick={openNativePicker} className="min-w-0 appearance-none [&::-webkit-date-and-time-value]:text-left" />
            </TextField>
          </div>
          <TextField size="large" label="사유" value={reason} onValueChange={({ value }) => setReason(value)} maxGraphemeCount={300}>
            <TextFieldTextarea maxLength={300} autoComplete="off" enterKeyHint="done" placeholder="예: 병원 진료가 있어요" />
          </TextField>
        </div>
      </BottomSheet>
    </>
  );
}
