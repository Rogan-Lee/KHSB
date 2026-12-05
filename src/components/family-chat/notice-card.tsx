import {
  CircleAlert,
  CircleCheck,
  CircleX,
  FileText,
  LogIn,
  LogOut,
  ThumbsUp,
  Undo2,
  type LucideIcon,
} from "lucide-react";

import type { FamilyNoticeCard } from "@/lib/family-notice";

const ICONS: Record<FamilyNoticeCard["icon"], LucideIcon> = {
  enter: LogIn,
  leave: LogOut,
  return: Undo2,
  merit: ThumbsUp,
  demerit: CircleAlert,
  report: FileText,
  approved: CircleCheck,
  rejected: CircleX,
};

/**
 * 가족 톡방 자동 안내 카드 — 입퇴실은 아이콘 한 줄, 나머지는 머리띠 + 항목.
 * 앱(apps/mobile/src/features/family-chat/notice-card.tsx)과 같은 모양. 운영진 화면이라 버튼은 없다.
 */
export function NoticeCard({ card }: { card: FamilyNoticeCard }) {
  const Icon = ICONS[card.icon];
  // 한글은 어절 단위로 줄을 바꾸고, 띄어쓰기 없는 긴 글만 중간에서 끊는다
  const wrap = "break-keep [overflow-wrap:anywhere]";
  const frame =
    "w-80 max-w-full rounded-r4 rounded-tl-r1_5 border border-stroke-neutral-muted bg-bg-layer-default";

  if (card.layout === "compact") {
    return (
      <div className={`${frame} flex items-center gap-x2_5 px-x3_5 py-x3`}>
        <span
          className="flex size-x9 shrink-0 items-center justify-center rounded-r3 bg-bg-brand-weak text-fg-brand"
          aria-hidden
        >
          <Icon className="size-x5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-x2">
            <p className="t4-bold text-fg-neutral">{card.title}</p>
            {card.rows[0] && (
              <span className="shrink-0 t3-medium tabular-nums text-fg-neutral-muted">{card.rows[0].value}</span>
            )}
          </div>
          <p className={`${wrap} t3-regular text-fg-neutral-muted`}>{card.body}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`${frame} overflow-hidden`}>
      <div className="flex items-end justify-between gap-x2 bg-bg-brand-weak px-x4 pb-x3_5 pt-x8">
        <div className="min-w-0">
          <p className="t2-medium text-fg-neutral-muted">강한선배</p>
          <p className={`${wrap} t6-bold text-fg-neutral`}>{card.title}</p>
        </div>
        <Icon className="size-x10 shrink-0 text-fg-brand" strokeWidth={1.8} aria-hidden />
      </div>
      <div className="flex flex-col gap-x3 px-x4 pb-x4 pt-x3_5">
        <p className={`${wrap} whitespace-pre-wrap t4-regular text-fg-neutral`}>{card.body}</p>
        {card.rows.length > 0 && (
          <dl className="flex flex-col gap-x1_5 border-t border-stroke-neutral-muted pt-x3">
            {card.rows.map((row) => (
              <div key={row.label} className="flex gap-x3">
                <dt className="w-x9 shrink-0 t3-regular text-fg-neutral-muted">{row.label}</dt>
                <dd className={`${wrap} min-w-0 t3-medium text-fg-neutral`}>{row.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
