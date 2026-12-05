"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import type { ParentRequestInbox } from "@/lib/parent-request-inbox";
import { useStickyState } from "@/hooks/use-sticky-state";
import { EmptyState } from "@/components/backoffice/ui";
import { cn, matchesSearch } from "@/lib/utils";
import { RequestDetail, type ReplySources } from "./request-detail";
import { directRow, INBOX_TABS, RequestList, threadRow, type InboxTab } from "./request-list";
import { dateTime, deliveryStep, deliveryStepRows, STEP_TONE, threadStepRows, type StepLabels } from "./request-steps";
import { DirectPane, RequestThreadPane } from "./request-thread";

/**
 * 학부모 요청함 — 목록 · 대화 · 정보 세 칸이 카드 하나 안에서 각자 스크롤한다.
 *
 * 창 높이 계산은 학생 메시지(src/app/online/inbox/_components/inbox-frame.tsx)와 같다:
 * 상단 바 56px · <main> 패딩(모바일 pt 20 / pb 64, md pt 32 / pb 64) · 탭 화면이라 --page-tabs-h 를 더 뺀다.
 *  - lg 이상: 목록 + 대화, xl 이상: 오른쪽 정보 칸까지.
 *  - lg 미만: 목록과 대화 중 하나만. 대화를 열면 목록이 숨고 뒤로 버튼이 나온다.
 *  - md 미만: 목록은 페이지 흐름 그대로(페이지가 스크롤), 대화는 셸 패딩·메뉴 탭을 덮어 화면 가득.
 *  - 창이 낮으면 대화 칸이 눌리지 않게 카드 높이를 지키고(min-h) 페이지가 스크롤한다.
 */
export function RequestInbox({
  inbox,
  aiEnabled,
  stepLabel,
  header,
}: {
  inbox: ParentRequestInbox;
  /** 문의 답변 AI 를 켰을 때만 답장 초안·근거 문서를 보인다 */
  aiEnabled: boolean;
  /** 단계 이름 (REQUEST_STEP_LABEL) — 서버 모듈이라 page 가 넘겨 준다 */
  stepLabel: StepLabels;
  /** 페이지 머리 — 휴대폰에서 대화를 열면 숨긴다 */
  header: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const selectedId = useSearchParams().get("id");
  const [storedTab, setTab] = useStickyState<InboxTab>("requests:tab", "open");
  // 저장된 값이 지금 없는 탭이면(탭 이름을 바꾸기 전에 남은 값) 처리 전으로
  const tab = INBOX_TABS.includes(storedTab) ? storedTab : "open";
  const [query, setQuery] = useStickyState("requests:query", "");
  // 이번에 쓴 답장 초안의 근거 문서 (요청 id 별) — 아래 입력 카드와 오른쪽 정보 칸이 같이 본다
  const [docs, setDocs] = useState<Record<string, ReplySources>>({});

  const rows =
    tab === "direct"
      ? inbox.direct.filter((d) => matchesSearch(query, d.student.name, d.content)).map((d) => directRow(d, stepLabel))
      : inbox.threads
          .filter((t) => (tab === "open" ? t.open : tab === "followUp" ? t.step === "DELIVERED" || t.step === "ACKED" : true))
          .filter((t) => matchesSearch(query, t.student.name, t.content))
          .map((t) => threadRow(t, stepLabel));

  // 고른 건은 주소(?id=)에 둔다 — 처리해서 목록(처리 전)에서 빠져도 그대로 열려 있고, 휴대폰 뒤로 가기로 목록에 돌아온다.
  // 고르지 않았으면 넓은 화면에서만 목록 첫 건을 미리 열어 둔다 (좁은 화면은 CSS 가 대화 칸을 숨긴다).
  const pickedThread = selectedId ? inbox.threads.find((t) => t.id === selectedId) : undefined;
  const pickedDirect = selectedId && !pickedThread ? inbox.direct.find((d) => d.id === selectedId) : undefined;
  const explicit = !!(pickedThread ?? pickedDirect);
  const firstId = rows[0]?.id;
  const thread = explicit ? pickedThread : tab === "direct" ? undefined : inbox.threads.find((t) => t.id === firstId);
  const direct = explicit ? pickedDirect : tab === "direct" ? inbox.direct.find((d) => d.id === firstId) : undefined;
  const shownId = thread?.id ?? direct?.id ?? null;

  function select(id: string | null) {
    const url = id ? `${pathname}?id=${id}` : pathname;
    // 목록 → 요청은 기록에 남기고, 요청 → 요청 · 닫기는 바꿔치기만 한다
    if (id && !explicit) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }

  function changed(id: string) {
    if (!explicit) select(id);
    router.refresh();
  }

  const student = thread?.student ?? direct?.student;
  const step = thread?.step ?? (direct ? deliveryStep(direct) : null);
  const stepChip = step ? { label: stepLabel[step], tone: STEP_TONE[step] } : null;
  const checkedOnly = thread && !thread.open && thread.step === "REQUESTED" && thread.checkedAt;
  const detail = student && (
    <RequestDetail
      rows={thread ? threadStepRows(thread) : deliveryStepRows(direct!)}
      labels={stepLabel}
      note={checkedOnly ? `${dateTime(checkedOnly)} 답장·전달 없이 확인만 했어요` : null}
      student={student}
      requestCount={inbox.threads.filter((t) => t.student.id === student.id).length}
      docs={thread && aiEnabled ? (docs[thread.id] ?? null) : undefined}
    />
  );

  return (
    <div
      className={cn(
        "flex flex-col",
        explicit &&
          "relative z-10 -mx-4 -mb-16 -mt-[calc(1.25rem_+_var(--page-tabs-h,0px))] h-[calc(100dvh_-_3.5rem)] bg-bg-layer-default",
        "md:static md:z-auto md:mx-0 md:-mb-8 md:mt-0 md:h-[calc(100dvh_-_7.5rem_-_var(--page-tabs-h,0px))] md:min-h-[40rem] md:bg-transparent",
      )}
    >
      <div className={cn("shrink-0", explicit && "hidden md:block")}>{header}</div>

      <div
        className={cn(
          "flex min-h-0 flex-1 overflow-hidden bg-bg-layer-default",
          explicit ? "md:rounded-r4 md:border md:border-stroke-neutral-muted" : "rounded-r4 border border-stroke-neutral-muted",
        )}
      >
        <aside
          aria-label="요청 목록"
          className={cn(
            "min-h-0 w-full shrink-0 flex-col lg:flex lg:w-80 lg:border-r lg:border-stroke-neutral-muted 2xl:w-[360px]",
            explicit ? "hidden" : "flex",
          )}
        >
          <RequestList
            tab={tab}
            onTab={(next) => {
              setTab(next);
              // 탭을 바꾸면 그 탭의 첫 건이 열리게 고른 것을 푼다
              if (explicit) select(null);
            }}
            counts={inbox.counts}
            query={query}
            onQuery={setQuery}
            rows={rows}
            shownId={shownId}
            explicit={explicit}
            onSelect={select}
          />
        </aside>

        <section aria-label="요청 내용" className={cn("min-h-0 min-w-0 flex-1 flex-col", explicit ? "flex" : "hidden lg:flex")}>
          {thread && stepChip ? (
            <RequestThreadPane
              key={thread.id}
              thread={thread}
              step={stepChip}
              detail={detail}
              aiEnabled={aiEnabled}
              sources={docs[thread.id] ?? null}
              onSources={(sources) => setDocs((prev) => ({ ...prev, [thread.id]: sources }))}
              onBack={() => select(null)}
              onChanged={() => changed(thread.id)}
            />
          ) : direct && stepChip ? (
            <DirectPane
              key={direct.id}
              item={direct}
              step={stepChip}
              detail={detail}
              onBack={() => select(null)}
              onChanged={() => changed(direct.id)}
            />
          ) : (
            <EmptyState
              icon={MessagesSquare}
              title="요청을 선택해 주세요"
              description="목록에서 고르면 요청과 답장, 전달한 내용이 이어서 보여요."
              className="h-full bg-bg-layer-fill"
            />
          )}
        </section>

        {detail && (
          <aside
            aria-label="요청 정보"
            className="hidden min-h-0 w-[280px] shrink-0 overflow-y-auto overscroll-contain border-l border-stroke-neutral-muted xl:block 2xl:w-80"
          >
            {detail}
          </aside>
        )}
      </div>
    </div>
  );
}
