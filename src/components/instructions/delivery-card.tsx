"use client";

import { isResultDue } from "@/lib/guidance-request";
import type { Delivery } from "@/lib/parent-request-inbox";
import { StatusBadge } from "@/components/backoffice/ui";
import { DeliveryFollowUp } from "./instruction-panel";
import { sentAtOf, when } from "./request-steps";

/**
 * 학생에게 전달한 글 한 건 — 누가 언제 전달했고, 학생이 확인했는지, 이후 경과를 남겼는지.
 * 학부모 요청으로 전달한 글이면 아래에서 이후 경과를 남기고, 직접 보낼 답장을 복사·기록한다 (DeliveryFollowUp).
 * 학부모 요청 대화 안과 "바로 전달" 탭이 같이 쓴다 — 바로 전달한 글은 알릴 학부모가 없어 아래 칸이 없다.
 */
export function DeliveryCard({ delivery: d, onChanged }: { delivery: Delivery; onChanged: () => void }) {
  const sentAt = sentAtOf(d);
  return (
    <article className="@container overflow-hidden rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
      <header className="flex flex-wrap items-center gap-x-x2 gap-y-x1 border-b border-stroke-neutral-muted bg-bg-layer-fill px-x4 py-x2_5">
        <StatusBadge tone="info">학생에게 전달</StatusBadge>
        <span className="t3-medium text-fg-neutral-muted">{d.sentByName ?? "운영진"}</span>
        {d.replyDue && <StatusBadge tone="warn">답장 보낼 때</StatusBadge>}
        {isResultDue(d) && <StatusBadge tone="warn">경과 남길 때</StatusBadge>}
        {/* 아직 안 된 단계는 눈에 띄게 — 지금 막힌 단계만 빨갛게 */}
        <p className="w-full t3-regular tabular-nums text-fg-neutral-subtle @md:ml-auto @md:w-auto">
          {when(sentAt, sentAt)} 전달 ·{" "}
          {d.ackedAt ? (
            `${when(d.ackedAt, sentAt)} 학생 확인`
          ) : (
            <span className={d.result ? undefined : "t3-medium text-fg-critical"}>학생 확인 전</span>
          )}
          {d.request && ` · ${d.result ? (d.result.at ? `${when(d.result.at, sentAt)} 이후 경과` : "이후 경과 남김") : "이후 경과 전"}`}
        </p>
      </header>

      <p className="whitespace-pre-wrap break-words px-x4 py-x3 t4-regular text-fg-neutral">{d.content}</p>

      {d.request && (
        <footer className="border-t border-stroke-neutral-muted px-x4 py-x2_5">
          <DeliveryFollowUp item={d} onChanged={onChanged} />
        </footer>
      )}
    </article>
  );
}
