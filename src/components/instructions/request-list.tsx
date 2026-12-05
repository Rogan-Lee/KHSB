"use client";

import { Inbox, SearchX } from "lucide-react";
import { isResultDue } from "@/lib/guidance-request";
import type { ParentRequestInbox, RequestThread } from "@/lib/parent-request-inbox";
import { EmptyState, SearchField, StatusBadge, type Tone } from "@/components/backoffice/ui";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn, timeAgo } from "@/lib/utils";
import { deliveryStep, sentAtOf, STEP_TONE, type StepLabels } from "./request-steps";

export const INBOX_TABS = ["open", "followUp", "all", "direct"] as const;
export type InboxTab = (typeof INBOX_TABS)[number];
export type DirectDelivery = ParentRequestInbox["direct"][number];

/** 목록 한 줄 — 학부모 요청과 바로 전달한 글이 같은 모양으로 나온다 */
export type InboxRow = {
  id: string;
  name: string;
  /** 요청한 사람 (바로 전달이면 전달한 사람) */
  by: string;
  at: string;
  preview: string;
  kind: string | null;
  /** 운영진이 붙여 넣어 등록한 요청을 받은 경로 ("카카오톡"·"문자"·"전화") */
  channel: string | null;
  chip: { label: string; tone: Tone };
  /** 챙길 일 — "답장 보낼 때"(직접 알릴 내용이 남음) · "경과 남길 때"(전달한 지 며칠 지남) */
  due: string[];
  open: boolean;
  aiPending: boolean;
};

export function threadRow(t: RequestThread, labels: StepLabels): InboxRow {
  // 답장·전달 없이 확인만 하고 닫은 요청은 "요청"(할 일)으로 보이지 않게 따로 적는다
  const checkedOnly = !t.open && t.step === "REQUESTED";
  return {
    id: t.id,
    name: t.student.name,
    by: t.createdByName,
    at: t.createdAt,
    preview: t.content,
    kind: t.kindLabel,
    channel: t.channel,
    chip: checkedOnly ? { label: "확인만 함", tone: "gray" } : { label: labels[t.step], tone: STEP_TONE[t.step] },
    due: [
      ...(t.deliveries.some((d) => d.replyDue) ? ["답장 보낼 때"] : []),
      ...(t.deliveries.some((d) => isResultDue(d)) ? ["경과 남길 때"] : []),
    ],
    open: t.open,
    aiPending: !!t.reply?.ai && t.open,
  };
}

export function directRow(d: DirectDelivery, labels: StepLabels): InboxRow {
  const step = deliveryStep(d);
  return {
    id: d.id,
    name: d.student.name,
    by: d.sentByName ?? "운영진",
    at: sentAtOf(d),
    preview: d.content,
    kind: null,
    channel: null,
    chip: { label: labels[step], tone: STEP_TONE[step] },
    due: [],
    open: false,
    aiPending: false,
  };
}

const EMPTY: Record<InboxTab, { title: string; description: string }> = {
  open: {
    title: "처리할 요청이 없어요",
    description: "학부모가 앱에서 요청을 남기거나, 카카오톡·문자로 받은 글을 붙여 넣어 등록하면 여기에 모여요.",
  },
  followUp: { title: "이후 경과를 남길 요청이 없어요", description: "학생에게 전달하고 이후 경과가 남은 요청이 여기에 모여요." },
  all: {
    title: "받은 요청이 없어요",
    description: "학부모가 앱에서 요청을 남기거나, 카카오톡·문자로 받은 글을 붙여 넣어 등록하면 여기에 모여요.",
  },
  direct: { title: "바로 전달한 내용이 없어요", description: "학부모 요청 없이 학생에게 전달한 글이 여기에 모여요." },
};

export function RequestList({
  tab,
  onTab,
  counts,
  query,
  onQuery,
  rows,
  shownId,
  explicit,
  onSelect,
}: {
  tab: InboxTab;
  onTab: (tab: InboxTab) => void;
  counts: ParentRequestInbox["counts"];
  query: string;
  onQuery: (query: string) => void;
  rows: InboxRow[];
  /** 오른쪽에 열려 있는 건 */
  shownId: string | null;
  /** 직접 고른 건인지 — 아니면(넓은 화면에서 첫 건을 미리 열어 둔 것) 넓은 화면에서만 표시한다 */
  explicit: boolean;
  onSelect: (id: string) => void;
}) {
  const tabs: { value: InboxTab; label: string; count?: number }[] = [
    { value: "open", label: "처리 전", count: counts.open },
    { value: "followUp", label: "이후 경과 전", count: counts.toFollowUp },
    { value: "all", label: "전체" },
    { value: "direct", label: "바로 전달" },
  ];

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="flex shrink-0 flex-col gap-x3 border-b border-stroke-neutral-muted px-x4 pb-x3 pt-x4">
        <Tabs value={tab} onValueChange={(v) => onTab(v as InboxTab)}>
          {/* 네 칸이 좁은 목록 폭에 들어가게 글자·여백을 한 단계 줄인다. 휴대폰에선 누르는 높이 44px */}
          <TabsList variant="segment" aria-label="요청 보기" className="flex w-full">
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value} className="min-w-0 flex-auto gap-x1 px-x1_5 t3-bold max-md:h-11">
                {t.label}
                {t.count != null && (
                  <span className={cn("tabular-nums", t.count > 0 ? "text-fg-brand" : "text-fg-placeholder")}>{t.count}</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <SearchField
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onClear={() => onQuery("")}
          onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
          placeholder="이름·내용 검색"
          aria-label="요청 검색"
          autoComplete="off"
          enterKeyHint="search"
          // 휴대폰에선 16px (iOS 확대 방지)
          className="sm:w-full [&_input]:t5-regular md:[&_input]:t4-regular"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {rows.length === 0 ? (
          query.trim() ? (
            <EmptyState compact icon={SearchX} title="검색 결과가 없어요" description="이름이나 내용을 다시 확인해 주세요." />
          ) : (
            <EmptyState compact icon={Inbox} title={EMPTY[tab].title} description={EMPTY[tab].description} />
          )
        ) : (
          <ul className="py-x1">
            {rows.map((r) => {
              const active = r.id === shownId;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(r.id)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "flex w-full flex-col gap-x1 px-x4 py-x3 text-left outline-none transition-colors focus-visible:shadow-[inset_0_0_0_2px_var(--seed-color-stroke-focus-ring)]",
                      !active && "hover:bg-bg-layer-default-pressed",
                      active && (explicit ? "bg-bg-neutral-weak" : "lg:bg-bg-neutral-weak"),
                    )}
                  >
                    <span className="flex w-full items-center gap-x1_5">
                      <span className="shrink-0 t4-bold text-fg-neutral">{r.name}</span>
                      <span className="min-w-0 truncate t3-regular text-fg-neutral-subtle">· {r.by}</span>
                      <span
                        className="ml-auto shrink-0 pl-x1 t2-regular tabular-nums text-fg-placeholder"
                        // "3분 전" 은 서버와 브라우저가 그리는 사이에 달라질 수 있다
                        suppressHydrationWarning
                      >
                        {timeAgo(r.at)}
                      </span>
                      {r.open && <span className="size-x2 shrink-0 rounded-full bg-bg-brand-solid" role="img" aria-label="처리 전" />}
                    </span>
                    <span className="w-full truncate t3-regular text-fg-neutral-muted">{r.preview}</span>
                    <span className="flex flex-wrap items-center gap-x1">
                      {r.kind && <StatusBadge tone="gray">{r.kind}</StatusBadge>}
                      {r.channel && <StatusBadge tone="gray">{r.channel}</StatusBadge>}
                      <StatusBadge tone={r.chip.tone}>{r.chip.label}</StatusBadge>
                      {r.due.map((label) => (
                        <StatusBadge key={label} tone="warn">
                          {label}
                        </StatusBadge>
                      ))}
                      {r.aiPending && <StatusBadge tone="violet">AI가 답함 · 확인 필요</StatusBadge>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
