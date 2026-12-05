// 학부모 요청 화면의 순수 계산 — 진행 단계 줄 · 단계 색 · 날짜 표시.
// @/lib/parent-request-inbox 는 prisma 를 끌어오므로 클라이언트 쪽은 타입만 가져온다 (단계 이름은 page 가 prop 으로 넘긴다).

import type { Delivery, RequestStep, RequestThread } from "@/lib/parent-request-inbox";
import type { Tone } from "@/components/backoffice/ui";

export type StepLabels = Record<RequestStep, string>;

/** 목록 칩·진행 단계가 같이 쓰는 색 — 요청(할 일) → 진행 중 → 이후 경과(끝) */
export const STEP_TONE: Record<RequestStep, Tone> = {
  REQUESTED: "warn",
  REPLIED: "info",
  DELIVERED: "info",
  ACKED: "info",
  RESULT: "ok",
};

export type StepRow = {
  step: RequestStep;
  /** done 지나온 단계 · current 지금 단계 · todo 아직 · skipped 건너뜀("없음") */
  state: "done" | "current" | "todo" | "skipped";
  at: string | null;
  /** 여러 건 중 일부만 됐을 때 "1/2건" */
  partial?: string;
};

type DeliveryTimes = {
  sentAt: string | null;
  createdAt: string;
  ackedAt: string | null;
  result: { at: string | null } | null;
};

/** 전달한 시각 — 전달한 글은 sentAt 이 늘 있다. 타입(toStudentView)만 null 을 허용해 만든 시각으로 받친다 */
export const sentAtOf = (d: Pick<DeliveryTimes, "sentAt" | "createdAt">) => d.sentAt ?? d.createdAt;

/** toISOString 문자열은 글자 순서가 곧 시간 순서다 */
const latest = (times: string[]) => times.reduce<string | null>((max, t) => (!max || t > max ? t : max), null);

/** 전달한 글마다 그 단계를 지났는지(지난 시각) — 모두 지나야 지난 것이고, 일부만이면 건수를 적는다 */
function progress(deliveries: DeliveryTimes[], passed: (d: DeliveryTimes) => { at: string | null } | null) {
  const hit = deliveries.flatMap((d) => passed(d) ?? []);
  const reached = deliveries.length > 0 && hit.length === deliveries.length;
  return {
    reached,
    at: reached ? latest(hit.flatMap((h) => h.at ?? [])) : null,
    partial: !reached && hit.length > 0 ? `${hit.length}/${deliveries.length}건` : undefined,
  };
}

/** 전달 한 건이 어디까지 갔는지 (requestStep 과 같은 기준) */
export function deliveryStep(d: Pick<DeliveryTimes, "ackedAt" | "result">): RequestStep {
  return d.result ? "RESULT" : d.ackedAt ? "ACKED" : "DELIVERED";
}

/**
 * 진행 단계 다섯 줄. 지금 단계보다 앞인데 하지 않은 단계는 skipped
 * (답장 없이 전달, 학생 확인 없이 이후 경과, 답장·전달 없이 확인만 한 요청).
 */
export function threadStepRows(t: {
  createdAt: string;
  reply: { at: string | null } | null;
  deliveries: DeliveryTimes[];
  step: RequestStep;
  open: boolean;
}): StepRow[] {
  const rows = [
    { step: "REQUESTED" as const, reached: true, at: t.createdAt },
    { step: "REPLIED" as const, reached: !!t.reply, at: t.reply?.at ?? null },
    { step: "DELIVERED" as const, reached: t.deliveries.length > 0, at: latest(t.deliveries.map(sentAtOf)) },
    { step: "ACKED" as const, ...progress(t.deliveries, (d) => (d.ackedAt ? { at: d.ackedAt } : null)) },
    { step: "RESULT" as const, ...progress(t.deliveries, (d) => d.result) },
  ];
  const current = rows.findIndex((r) => r.step === t.step);
  // 확인만 하고 닫은 요청 — 답장·전달은 하지 않기로 한 것
  const closedAt = !t.open && t.step === "REQUESTED" ? 2 : -1;
  return rows.map(({ reached, ...row }, i) => ({
    ...row,
    state: i === current ? "current" : reached ? "done" : i < current || i <= closedAt ? "skipped" : "todo",
  }));
}

/** 바로 전달한 글 — 요청·답장이 없고, 알릴 학부모가 없어 이후 경과도 남기지 않는다. 전달·학생 확인 두 줄 */
export function deliveryStepRows(d: DeliveryTimes): StepRow[] {
  const rows = threadStepRows({ createdAt: sentAtOf(d), reply: null, deliveries: [d], step: deliveryStep(d), open: false });
  return rows.slice(2, 4);
}

const KST = "Asia/Seoul";
const DAY = new Intl.DateTimeFormat("ko-KR", { timeZone: KST, month: "long", day: "numeric", weekday: "short" });
const TIME = new Intl.DateTimeFormat("ko-KR", { timeZone: KST, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DATE_TIME = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST,
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "12월 5일 (토)" — 대화 날짜 구분선 */
export const dayLabel = (iso: string) => DAY.format(new Date(iso));
/** "12. 5. 14:02" */
export const dateTime = (iso: string) => DATE_TIME.format(new Date(iso));
/**
 * base 와 같은 날이면 시각만, 아니면 날짜까지.
 * ponytail: 날짜 글자로 비교해 해가 다른 같은 날짜도 같은 날로 본다 — 한 요청의 흐름이 1년을 넘기면 연도까지 비교
 */
export const when = (iso: string, base: string) =>
  (dayLabel(iso) === dayLabel(base) ? TIME : DATE_TIME).format(new Date(iso));

export type ThreadEvent =
  | { kind: "request"; at: string }
  | { kind: "reply"; at: string }
  | { kind: "delivery"; at: string; delivery: Delivery }
  | { kind: "checked"; at: string };

/** 요청 한 건을 시간 순서로 — 요청, 답장, 전달(여러 건), 그리고 아무것도 하지 않고 확인만 했으면 그 표시 */
export function threadEvents(t: Pick<RequestThread, "createdAt" | "reply" | "deliveries" | "open" | "checkedAt">): ThreadEvent[] {
  const rest: ThreadEvent[] = [
    // 답장 시각이 없으면(옛 자료) 요청 바로 뒤에 둔다
    ...(t.reply ? [{ kind: "reply" as const, at: t.reply.at ?? t.createdAt }] : []),
    ...t.deliveries.map((delivery) => ({ kind: "delivery" as const, at: sentAtOf(delivery), delivery })),
    ...(!t.open && t.checkedAt && !t.reply && t.deliveries.length === 0 ? [{ kind: "checked" as const, at: t.checkedAt }] : []),
  ];
  // sort 는 순서를 지키는 정렬이라 시각이 같으면 답장 → 전달 순서가 남는다
  return [{ kind: "request", at: t.createdAt }, ...rest.sort((a, b) => a.at.localeCompare(b.at))];
}
