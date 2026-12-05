"use client";

import { Fragment, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { checkCommunication } from "@/actions/communications";
import type { RequestThread } from "@/lib/parent-request-inbox";
import { Avatar, StatusBadge, type Tone } from "@/components/backoffice/ui";
import { ConfirmDialog } from "@/components/backoffice/confirm-dialog";
import { MascotAvatar } from "@/components/inquiry-reply/mascot-avatar";
import { Button } from "@/components/ui/button";
import { DeliveryCard } from "./delivery-card";
import { RequestComposer } from "./request-composer";
import type { ReplySources } from "./request-detail";
import type { DirectDelivery } from "./request-list";
import { dayLabel, sentAtOf, threadEvents, when } from "./request-steps";

/** school 은 학부모 요청에만 있다 (바로 전달한 글은 학년까지) */
type Student = { id: string; name: string; grade: string; school?: string | null };

/** 대화 칸의 틀 — 머리(학생·버튼) · 좁은 화면용 진행 단계 접는 칸 · 대화(스크롤) · 아래 입력 카드 */
function PaneFrame({
  student,
  step,
  detail,
  actions,
  onBack,
  scrollKey,
  footer,
  children,
}: {
  student: Student;
  /** 접는 칸 머리에 보이는 지금 단계 */
  step: { label: string; tone: Tone };
  /** 진행 단계·학생·근거 문서 — 넓은 화면(xl)에선 오른쪽 칸에 따로 나온다 */
  detail: ReactNode;
  actions?: ReactNode;
  onBack: () => void;
  /** 바뀌면 대화 맨 아래로 내린다 (다른 건을 열었거나 답장·전달이 늘었을 때) */
  scrollKey: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    el?.scrollTo({ top: el.scrollHeight });
  }, [scrollKey]);

  const meta = [student.grade, student.school].filter(Boolean).join(" · ");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-x14 shrink-0 items-center gap-x2 border-b border-stroke-neutral-muted bg-bg-layer-default px-x2 lg:px-x4">
        <button
          type="button"
          onClick={onBack}
          aria-label="목록으로"
          className="grid size-11 shrink-0 place-items-center rounded-r2 text-fg-neutral-muted transition-colors hover:bg-bg-transparent-pressed lg:hidden"
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <Avatar name={student.name} size={32} className="hidden sm:inline-flex" />
        <p className="min-w-0 flex-1 truncate">
          <span className="t5-bold text-fg-neutral">{student.name}</span>
          {meta && <span className="ml-x1_5 t3-regular text-fg-neutral-subtle">{meta}</span>}
        </p>
        <div className="flex shrink-0 items-center gap-x1">
          <Button asChild variant="ghost" size="sm">
            <Link href={`/students/${student.id}`}>학생 상세</Link>
          </Button>
          {actions}
        </div>
      </header>

      <details className="group shrink-0 border-b border-stroke-neutral-muted bg-bg-layer-default xl:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-x2 px-x4 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--seed-color-stroke-focus-ring)] [&::-webkit-details-marker]:hidden">
          <span className="t4-bold text-fg-neutral">진행 단계</span>
          <StatusBadge tone={step.tone}>{step.label}</StatusBadge>
          <ChevronDown className="ml-auto size-4 text-fg-neutral-subtle transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="max-h-[45dvh] overflow-y-auto overscroll-contain border-t border-stroke-neutral-muted">{detail}</div>
      </details>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-bg-layer-fill px-x4 pb-x4 lg:px-x5">
        <div className="mx-auto flex max-w-3xl flex-col gap-x3">{children}</div>
      </div>

      {footer}
    </div>
  );
}

function DayDivider({ at }: { at: string }) {
  return (
    <div className="flex justify-center pt-x4" role="separator">
      <span className="rounded-full bg-bg-neutral-weak px-x3 py-x1 t2-medium text-fg-neutral-subtle">{dayLabel(at)}</span>
    </div>
  );
}

/** 학부모 요청 한 건 — 요청 → 답장 → 전달한 글이 시간 순서로 이어지고, 아래에서 바로 답장·전달한다 */
export function RequestThreadPane({
  thread,
  step,
  detail,
  aiEnabled,
  sources,
  onSources,
  onBack,
  onChanged,
}: {
  thread: RequestThread;
  step: { label: string; tone: Tone };
  detail: ReactNode;
  aiEnabled: boolean;
  sources: ReplySources | null;
  onSources: (sources: ReplySources) => void;
  onBack: () => void;
  /** 답장·전달·확인 뒤 — 같은 건을 그대로 열어 둔 채 새로 읽는다 */
  onChanged: () => void;
}) {
  const [checkOpen, setCheckOpen] = useState(false);
  const [checking, startCheck] = useTransition();
  const events = threadEvents(thread);

  function checkOnly() {
    startCheck(async () => {
      try {
        await checkCommunication(thread.id, thread.student.id);
        toast.success("확인 처리했어요");
        setCheckOpen(false);
        onChanged();
      } catch {
        toast.error("처리하지 못했어요. 잠시 뒤 다시 시도해 주세요");
      }
    });
  }

  return (
    <>
      <PaneFrame
        student={thread.student}
        step={step}
        detail={detail}
        onBack={onBack}
        scrollKey={`${thread.id}:${events.length}`}
        actions={
          thread.open && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setCheckOpen(true)}>
              확인만
            </Button>
          )
        }
        footer={
          <RequestComposer thread={thread} aiEnabled={aiEnabled} sources={sources} onSources={onSources} onChanged={onChanged} />
        }
      >
        {events.map((e, i) => {
          const newDay = i === 0 || dayLabel(events[i - 1].at) !== dayLabel(e.at);
          return (
            <Fragment key={e.kind === "delivery" ? e.delivery.id : e.kind}>
              {newDay && <DayDivider at={e.at} />}
              {e.kind === "request" && (
                <div className="flex flex-col items-start gap-x1">
                  <p className="flex flex-wrap items-center gap-x1_5 px-x1 t3-regular tabular-nums text-fg-neutral-subtle">
                    <span>
                      {/* 붙여 넣어 등록한 요청은 쓴 사람이 운영진이다 */}
                      <span className="t3-medium text-fg-neutral-muted">
                        {thread.createdByName}
                        {thread.channel && " 등록"}
                      </span>{" "}
                      · {when(e.at, e.at)}
                    </span>
                    {thread.channel && <StatusBadge tone="gray">{thread.channel}</StatusBadge>}
                    {!thread.parentInApp && <StatusBadge tone="gray">앱 알림 없음</StatusBadge>}
                  </p>
                  <div className="max-w-[min(88%,36rem)] rounded-r4 rounded-tl-r1_5 bg-bg-layer-default px-x3_5 py-x2_5 shadow-[inset_0_0_0_1px_var(--seed-color-stroke-neutral-muted)]">
                    <StatusBadge tone="gray" className="mb-x1_5">
                      {thread.kindLabel}
                    </StatusBadge>
                    <p className="whitespace-pre-wrap break-words t4-regular text-fg-neutral">{thread.content}</p>
                  </div>
                  {/* 앱을 쓰지 않는 학부모 안내는 전달한 뒤엔 전달한 글 카드가 이어받는다 (답장 직접 보내기) */}
                  {!thread.canReply && (thread.parentInApp || thread.deliveries.length === 0) && (
                    <p className="px-x1 t3-regular text-fg-neutral-subtle">
                      {thread.parentInApp
                        ? "운영진이 대신 적은 요청이라 앱 답장은 보낼 수 없어요. 학생에게 전달하면 학부모 앱으로 알려요."
                        : "앱을 쓰지 않는 학부모예요. 학생에게 전달한 뒤 답장을 복사해 직접 보내 주세요."}
                    </p>
                  )}
                </div>
              )}
              {e.kind === "reply" && thread.reply && (
                <div className="flex flex-col items-end gap-x1">
                  <p className="flex flex-wrap items-center justify-end gap-x1_5 px-x1 t3-regular tabular-nums text-fg-neutral-subtle">
                    {thread.reply.ai && <MascotAvatar className="size-x5" />}
                    {thread.reply.ai && <StatusBadge tone="violet">자동 답장</StatusBadge>}
                    <span>
                      <span className="t3-medium text-fg-neutral-muted">{thread.reply.name}</span>
                      {thread.reply.at && ` · ${when(thread.reply.at, thread.reply.at)}`}
                    </span>
                  </p>
                  <div className="max-w-[min(88%,36rem)] rounded-r4 rounded-tr-r1_5 bg-bg-brand-weak px-x3_5 py-x2_5">
                    <p className="whitespace-pre-wrap break-words t4-regular text-fg-neutral">{thread.reply.content}</p>
                  </div>
                </div>
              )}
              {e.kind === "delivery" && <DeliveryCard delivery={e.delivery} onChanged={onChanged} />}
              {e.kind === "checked" && (
                <p className="mx-auto rounded-r2 bg-bg-neutral-weak px-x3 py-x1 text-center t2-regular tabular-nums text-fg-neutral-subtle">
                  {when(e.at, e.at)} 답장·전달 없이 확인만 했어요
                </p>
              )}
            </Fragment>
          );
        })}
      </PaneFrame>

      <ConfirmDialog
        open={checkOpen}
        onOpenChange={setCheckOpen}
        title="확인만 하고 닫을까요?"
        description="처리 전 목록에서 빠져요. 보내지 않은 전달 사항 초안은 지워져요."
        confirmLabel="확인만 하기"
        pending={checking}
        onConfirm={checkOnly}
      />
    </>
  );
}

/** 학부모 요청 없이 바로 전달한 글 한 건 — 같은 카드. 알릴 학부모가 없어 답장·전달 입력도, 이후 경과도 없다 */
export function DirectPane({
  item,
  step,
  detail,
  onBack,
  onChanged,
}: {
  item: DirectDelivery;
  step: { label: string; tone: Tone };
  detail: ReactNode;
  onBack: () => void;
  onChanged: () => void;
}) {
  return (
    <PaneFrame student={item.student} step={step} detail={detail} onBack={onBack} scrollKey={item.id}>
      <DayDivider at={sentAtOf(item)} />
      <DeliveryCard delivery={item} onChanged={onChanged} />
    </PaneFrame>
  );
}
