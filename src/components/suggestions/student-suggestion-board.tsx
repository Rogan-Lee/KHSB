"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { useStickyState } from "@/hooks/use-sticky-state";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Trash2, MessageSquareReply, Loader2, EyeOff, Eye, MessageSquarePlus, CheckCircle2, ChevronDown, ChevronUp,
} from "lucide-react";
import {
  setSuggestionStatus,
  replyToSuggestion,
  deleteStudentSuggestion,
  setSuggestionHidden,
  type StaffSuggestionView,
} from "@/actions/student-suggestions";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  STATUS_LABELS,
  STATUS_ORDER,
} from "@/lib/suggestions";
import { splitSuggestions } from "@/lib/suggestion-order";
import type { SuggestionCategory, SuggestionStatus } from "@/generated/prisma/enums";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyState,
  FilterChip,
  FormActions,
  SearchField,
  Section,
  Segmented,
  StatusBadge,
  Toolbar,
  type Tone,
} from "@/components/backoffice/ui";
import { cn, matchesSearch } from "@/lib/utils";
import { useConfirmDialog } from "./use-confirm-dialog";

// 상태 배지 — SEED 역할색 (lib/suggestions 의 STATUS_BADGE 는 학생 포털 등 다른 화면용으로 남겨 둔다)
const STATUS_TONE: Record<SuggestionStatus, Tone> = {
  RECEIVED: "warn",
  REVIEWING: "info",
  REFLECTED: "ok",
  DECLINED: "gray",
};

function fmt(iso: string): string {
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

const DONE_STEP = 10;

export function StudentSuggestionBoard({
  initial,
  canDelete,
}: {
  initial: StaffSuggestionView[];
  canDelete: boolean;
}) {
  const [categoryFilter, setCategoryFilter] = useStickyState<SuggestionCategory | "ALL">("suggestions:category", "ALL");
  const [query, setQuery] = useStickyState("suggestions:query", "");
  const [showDone, setShowDone] = useStickyState("suggestions:showDone", false);
  const [doneVisible, setDoneVisible] = useState(DONE_STEP);
  const { confirm, dialog } = useConfirmDialog();

  // 상태는 구획(처리할 것 / 끝난 것)으로 나누고, 분류·검색만 거른다
  const { open, done } = useMemo(
    () =>
      splitSuggestions(
        initial.filter(
          (s) =>
            (categoryFilter === "ALL" || s.category === categoryFilter) &&
            matchesSearch(query, s.studentName, s.title, s.content)
        )
      ),
    [initial, categoryFilter, query]
  );
  const filtering = categoryFilter !== "ALL" || query.trim() !== "";
  const statusCount = (rows: StaffSuggestionView[], st: SuggestionStatus) => rows.filter((s) => s.status === st).length;
  const categoryCount = (c: SuggestionCategory) => initial.filter((s) => s.category === c).length;

  const renderCard = (s: StaffSuggestionView) => (
    <SuggestionCard key={s.id} s={s} canDelete={canDelete} confirm={confirm} />
  );

  return (
    <div className="flex flex-col gap-x4">
      <Toolbar className="mb-0">
        <SearchField
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery("")}
          placeholder="이름·제목·내용 검색"
          aria-label="건의사항 검색"
        />
        <span className="mr-x1 t3-medium text-fg-neutral-subtle">분류</span>
        <FilterChip selected={categoryFilter === "ALL"} count={initial.length} onClick={() => setCategoryFilter("ALL")}>
          전체
        </FilterChip>
        {CATEGORY_ORDER.map((c) => (
          <FilterChip key={c} selected={categoryFilter === c} count={categoryCount(c)} onClick={() => setCategoryFilter(c)}>
            {CATEGORY_LABELS[c]}
          </FilterChip>
        ))}
      </Toolbar>

      {initial.length === 0 ? (
        <Section>
          <EmptyState
            icon={MessageSquarePlus}
            title="아직 들어온 건의사항이 없어요"
            description="학생이 포털에서 건의를 올리면 여기에 모여요."
          />
        </Section>
      ) : (
        <>
          {/* 처리할 것 — 접수 → 검토중, 각각 오래 기다린 순으로 전부 */}
          <Section
            title="처리할 것"
            count={open.length}
            description="접수된 건의가 먼저, 그다음 검토중이에요. 오래 기다린 순으로 보여요."
            flush
          >
            {open.length === 0 ? (
              <EmptyState
                compact
                icon={filtering ? MessageSquarePlus : CheckCircle2}
                title={
                  !filtering
                    ? "처리할 건의가 없어요"
                    : query.trim()
                      ? "검색 결과가 없어요"
                      : "이 분류에는 처리할 건의가 없어요"
                }
                description={filtering ? "검색어나 분류를 바꿔 보세요." : "새 건의가 들어오면 여기에 보여요."}
                className="border-t border-stroke-neutral-muted"
              />
            ) : (
              <ul className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
                {open.map((s, i) => (
                  <Fragment key={s.id}>
                    {(i === 0 || open[i - 1].status !== s.status) && (
                      <li className="flex items-center gap-x1_5 bg-bg-layer-fill px-x5 py-x1_5 t3-bold text-fg-neutral-subtle">
                        <span>{STATUS_LABELS[s.status]}</span>
                        <span className="tabular-nums">{statusCount(open, s.status)}</span>
                      </li>
                    )}
                    {renderCard(s)}
                  </Fragment>
                ))}
              </ul>
            )}
          </Section>

          {/* 끝난 것 — 기록 확인용이라 접어 두고, 펼치면 최근에 처리한 10건부터 */}
          {done.length > 0 && (
            <Section
              title="끝난 것"
              count={done.length}
              description={`${STATUS_LABELS.REFLECTED} ${statusCount(done, "REFLECTED")}건 · ${STATUS_LABELS.DECLINED} ${statusCount(done, "DECLINED")}건 · 최근에 처리한 순`}
              actions={
                <Button variant="ghost" size="xs" onClick={() => setShowDone((p) => !p)} aria-expanded={showDone}>
                  {showDone ? <ChevronUp /> : <ChevronDown />}
                  {showDone ? "접기" : "펼치기"}
                </Button>
              }
              flush
            >
              {showDone && (
                <ul className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
                  {done.slice(0, doneVisible).map(renderCard)}
                </ul>
              )}
              {showDone && done.length > doneVisible && (
                <div className="border-t border-stroke-neutral-muted px-x5 py-x3">
                  <Button variant="ghost" size="sm" onClick={() => setDoneVisible((n) => n + DONE_STEP)}>
                    <ChevronDown />
                    더 보기 (남은 {done.length - doneVisible}건)
                  </Button>
                </div>
              )}
            </Section>
          )}
        </>
      )}
      {dialog}
    </div>
  );
}

function SuggestionCard({
  s,
  canDelete,
  confirm,
}: {
  s: StaffSuggestionView;
  canDelete: boolean;
  confirm: ReturnType<typeof useConfirmDialog>["confirm"];
}) {
  const router = useRouter();
  const [replyOpen, setReplyOpen] = useState(false);
  const [reply, setReply] = useState(s.staffReply ?? "");
  // 본문·답변은 3줄까지만 — 실제로 잘린 글이 있을 때만 "펼치기"를 보인다
  // ponytail: 잘렸는지는 그릴 때만 잰다. 창을 좁힌 직후엔 다음 렌더까지 버튼이 늦을 수 있다(필요해지면 ResizeObserver)
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const measure = (el: HTMLParagraphElement | null) => {
    if (el && el.scrollHeight > el.clientHeight) setClipped(true);
  };
  const [pending, startTransition] = useTransition();

  function changeStatus(status: SuggestionStatus) {
    startTransition(async () => {
      try {
        await setSuggestionStatus({ id: s.id, status });
        toast.success(`상태: ${STATUS_LABELS[status]}`);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "변경 실패");
      }
    });
  }

  function saveReply() {
    if (!reply.trim()) return toast.error("답변 내용을 입력하세요");
    startTransition(async () => {
      try {
        await replyToSuggestion({ id: s.id, reply });
        toast.success("답변을 저장했어요 (학생에게 안내됩니다)");
        setReplyOpen(false);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "저장 실패");
      }
    });
  }

  async function remove() {
    const ok = await confirm({
      title: "이 건의사항을 삭제할까요?",
      description: `「${s.title}」\n삭제하면 학생 포털에 ‘삭제됨’으로 안내돼요.`,
      confirmLabel: "삭제",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      try {
        await deleteStudentSuggestion(s.id);
        toast.success("삭제했어요 (학생에게 안내됩니다)");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "삭제 실패");
      }
    });
  }

  function toggleHidden() {
    startTransition(async () => {
      try {
        await setSuggestionHidden({ id: s.id, hidden: !s.isHidden });
        toast.success(s.isHidden ? "숨김 해제했어요" : "숨김 처리했어요");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "변경 실패");
      }
    });
  }

  return (
    <li className={cn(s.isHidden && "bg-bg-layer-fill")}>
      <div className={cn("px-x5 pt-x4", s.isHidden && "opacity-60")}>
        <div className="flex flex-wrap items-center gap-x1_5">
          <StatusBadge tone={STATUS_TONE[s.status]}>{STATUS_LABELS[s.status]}</StatusBadge>
          <StatusBadge tone="gray">{CATEGORY_LABELS[s.category]}</StatusBadge>
          {s.isHidden && (
            <StatusBadge tone="gray">
              <EyeOff />숨김
            </StatusBadge>
          )}
          <span className="ml-x1 t4-medium text-fg-neutral">{s.studentName}</span>
          <span className="t3-regular text-fg-neutral-subtle">{s.studentGrade}</span>
          <span className="ml-auto t3-regular tabular-nums text-fg-neutral-subtle">{fmt(s.createdAt)}</span>
        </div>

        <p className="mt-x3 t5-bold text-fg-neutral">{s.title}</p>
        <p
          ref={measure}
          className={cn("mt-x1 whitespace-pre-wrap t4-regular text-fg-neutral-muted", !expanded && "line-clamp-3")}
        >
          {s.content}
        </p>

        {s.staffReply && !replyOpen && (
          <div className="mt-x4 rounded-r3 bg-bg-layer-fill px-x4 py-x3">
            <p className="flex items-center gap-x1 t3-medium text-fg-neutral-subtle">
              <MessageSquareReply className="size-3.5" aria-hidden />
              답변{s.handledByName ? ` · ${s.handledByName}` : ""}
            </p>
            <p
              ref={measure}
              className={cn("mt-x1 whitespace-pre-wrap t4-regular text-fg-neutral", !expanded && "line-clamp-3")}
            >
              {s.staffReply}
            </p>
          </div>
        )}

        {clipped && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setExpanded((p) => !p)}
            aria-expanded={expanded}
            className="-ml-2 mt-x1"
          >
            {expanded ? <ChevronUp /> : <ChevronDown />}
            {expanded ? "접기" : "펼치기"}
          </Button>
        )}
      </div>

      {replyOpen && (
        <div className="px-x5 pt-x4">
          <Textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="학생에게 전달할 답변 (반영 결과 안내)"
            aria-label="답변"
            autoFocus
          />
          <FormActions>
            <Button type="button" variant="ghost" size="sm" onClick={() => setReplyOpen(false)}>
              취소
            </Button>
            <Button type="button" size="sm" onClick={saveReply} disabled={pending}>
              {pending ? "저장 중…" : "답변 저장"}
            </Button>
          </FormActions>
        </div>
      )}

      {/* 상태 변경 + 답변 + 숨김/삭제 */}
      <div className="flex flex-wrap items-center gap-x2 px-x5 pb-x4 pt-x3">
        <span className="t3-medium text-fg-neutral-subtle">상태 변경</span>
        <Segmented
          aria-label="건의사항 상태 변경"
          value={s.status}
          onChange={(st) => {
            if (st !== s.status) changeStatus(st);
          }}
          disabled={pending}
          options={STATUS_ORDER.map((st) => ({ value: st, label: STATUS_LABELS[st] }))}
          className="w-full sm:w-auto"
        />
        <div className="ml-auto flex items-center gap-x1">
          {pending && <Loader2 className="size-4 animate-spin text-fg-neutral-subtle" aria-label="처리 중" />}
          {!replyOpen && (
            <Button type="button" variant="secondary" size="sm" onClick={() => setReplyOpen(true)}>
              <MessageSquareReply /> {s.staffReply ? "답변 수정" : "답변하기"}
            </Button>
          )}
          {canDelete && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleHidden}
              disabled={pending}
              title={s.isHidden ? "숨김 해제" : "숨김 처리"}
              aria-label={s.isHidden ? "숨김 해제" : "숨김 처리"}
            >
              {s.isHidden ? <Eye /> : <EyeOff />}
            </Button>
          )}
          {canDelete && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={remove}
              disabled={pending}
              title="삭제"
              aria-label="삭제"
              className="text-fg-critical"
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
