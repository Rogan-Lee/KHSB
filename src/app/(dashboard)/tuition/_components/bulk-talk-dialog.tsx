"use client";

// 알림톡 청구서 한 번에 보내기 — 납부 전 청구서를 "앱 알림을 못 받는 학부모 / 받는 학부모 / 이미 보낸 청구서"로
// 갈라 보여 주고, 고른 묶음에 차례로 보낸다. 묶음째로 고르거나 명단을 펴서 한 명씩 빼고 넣을 수 있다.
// 보낼 때마다 쌤포인트가 차감되므로 기본은 앱 알림을 못 받는 학부모만 (목록에서 직접 골라 연 경우는 고른 것 전부).
// 한 요청에 다 보내면 오래 걸려 끊길 수 있어 몇 건씩 나눠 보내며 진행 상황을 보여 준다.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Notice, ProgressBar } from "@/components/backoffice/ui";
import { loadTuitionProviderBalance, sendTuitionBillTalk, type TuitionTalkResult } from "@/actions/tuition";
import { useStickyState } from "@/hooks/use-sticky-state";
import type { AdminInvoiceRow } from "@/lib/tuition/admin-data";
import type { TuitionProviderInfo } from "@/lib/tuition/provider-info";
import { planTalkTargets, TALK_POINT_COST } from "@/lib/tuition/talk-targets";
import { cn } from "@/lib/utils";
import { callTuition, shortDate } from "./shared";

/** 한 요청에 보내는 건수 — 건마다 결제사를 부르므로 요청 하나가 서버 제한 시간 안에 끝나는 크기로 둔다 */
const CHUNK = 10;

const points = (value: number) => `${value.toLocaleString("ko-KR")}P`;

type GroupKey = "needed" | "app" | "sent";

// 보내는 순서이기도 하다 (꼭 필요한 학부모부터)
const GROUPS: { key: GroupKey; title: string; hint: string }[] = [
  { key: "needed", title: "앱 알림을 못 받는 학부모", hint: "앱에 가입하지 않았거나 알림을 꺼 둔 학부모예요." },
  { key: "app", title: "앱 알림을 받는 학부모", hint: "앱으로 청구 안내를 받아요. 알림톡도 함께 보내려면 선택해 주세요." },
  { key: "sent", title: "이미 알림톡을 보낸 청구서", hint: "다시 보내면 쌤포인트가 한 번 더 차감돼요." },
];

export function BulkTalkDialog({
  rows,
  scopeLabel,
  pickedByHand,
  provider,
  onClose,
  onDone,
}: {
  /** 보낼 후보 — 납부 전 청구서 */
  rows: AdminInvoiceRow[];
  /** 후보가 무엇인지 ("방금 발행한 청구서" 등) */
  scopeLabel: string;
  /** 목록에서 직접 고른 청구서인지 — 그러면 고른 것 전부를 보낼 대상으로 시작한다 */
  pickedByHand: boolean;
  provider: TuitionProviderInfo;
  onClose: () => void;
  /** 발송이 끝났을 때 — requested 는 보내려던 건수 (결과보다 많으면 중간에 멈춘 것) */
  onDone: (results: TuitionTalkResult[], requested: number) => void;
}) {
  const router = useRouter();
  const plan = planTalkTargets(rows);
  // 앱 알림을 받는 학부모에게도 보낼지는 시설마다 정해 두고 쓰는 선택이라 기억해 둔다
  const [includeApp, setIncludeApp] = useStickyState("tuition-talk:include-app", false);
  const groupDefault: Record<GroupKey, boolean> = {
    needed: true,
    app: pickedByHand || includeApp,
    sent: pickedByHand,
  };
  // 묶음째로 고른 값과 한 명씩 고른 값 — 한 명씩 고른 값이 먼저다
  const [groupChoice, setGroupChoice] = useState<Partial<Record<GroupKey, boolean>>>({});
  const [rowChoice, setRowChoice] = useState<Record<string, boolean>>({});
  const isOn = (key: GroupKey, row: AdminInvoiceRow) => rowChoice[row.id] ?? groupChoice[key] ?? groupDefault[key];

  function toggleGroup(key: GroupKey, on: boolean) {
    setGroupChoice((prev) => ({ ...prev, [key]: on }));
    // 묶음을 통째로 바꾸면 그 묶음에서 한 명씩 고른 값은 지운다
    setRowChoice((prev) => {
      const next = { ...prev };
      for (const row of plan[key]) delete next[row.id];
      return next;
    });
    if (key === "app" && !pickedByHand) setIncludeApp(on);
  }
  const toggleRow = (row: AdminInvoiceRow, on: boolean) => setRowChoice((prev) => ({ ...prev, [row.id]: on }));
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const stopRequested = useRef(false);
  const [stopping, setStopping] = useState(false);
  const [balance, setBalance] = useState<{ balance: number | null; chargeUrl: string | null } | null>(null);

  useEffect(() => {
    if (!provider.hasBalance) return;
    let alive = true;
    void callTuition(() => loadTuitionProviderBalance()).then((res) => {
      if (alive && res.ok) setBalance(res.data);
    });
    return () => {
      alive = false;
    };
  }, [provider.hasBalance]);

  // 꼭 필요한 학부모부터 보낸다 — 포인트가 모자라 중간에 멈춰도 앱 알림을 못 받는 학부모가 먼저 받는다
  const chosen = GROUPS.flatMap(({ key }) => plan[key].filter((row) => isOn(key, row)));
  const estimate = chosen.length * TALK_POINT_COST;
  const short = typeof balance?.balance === "number" && balance.balance < estimate;
  const blocked = [...plan.noPhone, ...plan.onsite];

  async function send() {
    const ids = chosen.map((row) => row.id);
    if (ids.length === 0) return;
    stopRequested.current = false;
    setRun({ done: 0, total: ids.length });
    const results: TuitionTalkResult[] = [];
    let failure: string | null = null;
    for (let i = 0; i < ids.length && !stopRequested.current; i += CHUNK) {
      const res = await callTuition(() => sendTuitionBillTalk(ids.slice(i, i + CHUNK)));
      if (!res.ok) {
        failure = res.error;
        break;
      }
      results.push(...res.data.results);
      setRun({ done: results.length, total: ids.length });
      // 한 묶음이 통째로 실패하면(포인트 부족·결제사 장애) 나머지는 보내지 않는다 — 같은 실패만 쌓인다
      if (res.data.sent === 0) break;
    }
    if (failure) toast.error(failure);
    router.refresh();
    onDone(results, ids.length);
  }

  const sending = run !== null;

  return (
    <Dialog open onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className={cn("max-w-md", sending && "[&>button:last-child]:hidden")}>
        <DialogHeader>
          <DialogTitle>알림톡 청구서 보내기</DialogTitle>
          <DialogDescription>
            {provider.label}에서 학부모 휴대폰으로 카카오 알림톡 청구서를 보내요. 학부모는 앱이 없어도 알림톡에서 바로
            결제할 수 있어요.
          </DialogDescription>
        </DialogHeader>

        {run ? (
          <div className="flex flex-col gap-x3 py-x2" aria-live="polite">
            <p className="t4-medium text-fg-neutral">
              보내는 중이에요{" "}
              <span className="tabular-nums text-fg-neutral-muted">
                {run.done} / {run.total}건
              </span>
            </p>
            <ProgressBar value={run.total === 0 ? 0 : run.done / run.total} />
            <p className="t3-regular text-fg-neutral-subtle">
              창을 닫지 말고 기다려 주세요. 중단하면 이미 보낸 알림톡은 그대로 가고 남은 청구서만 보내지 않아요.
            </p>
          </div>
        ) : rows.length === 0 ? (
          // 발행 직후에는 새 청구서 목록이 조금 뒤에 도착한다
          <p className="py-x4 t4-regular text-fg-neutral-muted" aria-live="polite">
            {scopeLabel}를 불러오는 중이에요…
          </p>
        ) : (
          <div className="flex flex-col gap-x3">
            <p className="t3-medium text-fg-neutral-muted">
              {scopeLabel} <span className="tabular-nums">{rows.length}건</span> 중 보낼 대상
            </p>
            <ul className="divide-y divide-stroke-neutral-muted rounded-r3 border border-stroke-neutral-muted">
              {GROUPS.map(({ key, title, hint }) => (
                <TargetGroup
                  key={key}
                  title={title}
                  hint={hint}
                  rows={plan[key]}
                  isOn={(row) => isOn(key, row)}
                  onToggleAll={(on) => toggleGroup(key, on)}
                  onToggleRow={toggleRow}
                />
              ))}
            </ul>

            {blocked.length > 0 && (
              <Notice tone="warn" title={`보낼 수 없는 청구서 ${blocked.length}건`}>
                {plan.noPhone.length > 0 && (
                  <span className="block">
                    학부모 휴대폰 번호 확인 필요: {plan.noPhone.map((row) => row.student.name).join(", ")}
                  </span>
                )}
                {plan.onsite.length > 0 && (
                  <span className="block">
                    현장 결제 신청 중: {plan.onsite.map((row) => row.student.name).join(", ")}
                  </span>
                )}
              </Notice>
            )}

            {provider.hasBalance && chosen.length > 0 && (
              <p className="t3-regular tabular-nums text-fg-neutral-muted">
                예상 차감 약 {points(estimate)} (건당 약 {points(TALK_POINT_COST)})
                {typeof balance?.balance === "number" && ` · 쌤포인트 잔액 ${points(balance.balance)}`}
              </p>
            )}
            {short && (
              <Notice tone="bad">
                쌤포인트가 모자라 일부는 보내지 못할 수 있어요. 충전한 뒤 보내 주세요.
                {balance?.chargeUrl && (
                  <a
                    href={balance.chargeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 w-fit items-center t4-medium underline underline-offset-4"
                  >
                    충전하러 가기
                  </a>
                )}
              </Notice>
            )}
          </div>
        )}

        <DialogFooter>
          {run ? (
            <Button
              variant="secondary"
              disabled={stopping}
              onClick={() => {
                stopRequested.current = true;
                setStopping(true);
              }}
            >
              {stopping ? "멈추는 중…" : "중단"}
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={onClose}>
                닫기
              </Button>
              <Button onClick={send} disabled={chosen.length === 0}>
                {chosen.length > 0 ? `${chosen.length}건 알림톡 보내기` : "보낼 대상을 골라 주세요"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TargetGroup({
  title,
  hint,
  rows,
  isOn,
  onToggleAll,
  onToggleRow,
}: {
  title: string;
  hint: string;
  rows: AdminInvoiceRow[];
  isOn: (row: AdminInvoiceRow) => boolean;
  onToggleAll: (on: boolean) => void;
  onToggleRow: (row: AdminInvoiceRow, on: boolean) => void;
}) {
  const empty = rows.length === 0;
  const count = rows.filter(isOn).length;
  const all = count === rows.length;
  return (
    <li className="px-x4 py-x3">
      <label className={cn("flex items-start gap-x3", empty ? "cursor-default" : "cursor-pointer")}>
        <Checkbox
          checked={empty || count === 0 ? false : all ? true : "indeterminate"}
          // 일부만 골라 둔 상태에서 누르면 전부 고른다
          onCheckedChange={() => onToggleAll(!all)}
          disabled={empty}
          className="mt-x0_5"
        />
        <span className="min-w-0 flex-1">
          <span className={cn("block t4-medium", empty ? "text-fg-disabled" : "text-fg-neutral")}>{title}</span>
          <span className="mt-x0_5 block t3-regular text-fg-neutral-subtle">{hint}</span>
        </span>
        <span className={cn("shrink-0 t4-bold tabular-nums", empty ? "text-fg-disabled" : "text-fg-neutral")}>
          {!empty && count > 0 && !all ? `${count}/${rows.length}건` : `${rows.length}건`}
        </span>
      </label>
      {!empty && (
        <details className="group -mb-x2 pl-[30px]">
          {/* 터치 영역 44px — flex 로 바꾸면 기본 세모가 사라져 아이콘을 직접 둔다 */}
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-x1 rounded-r1 t3-medium text-fg-neutral-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
            명단에서 고르기
          </summary>
          {/* 여섯 줄 반 높이 — 마지막 줄이 반쯤 걸쳐 보여 아래로 더 있음을 알린다 */}
          <ul className="grid max-h-72 grid-cols-2 gap-x-x3 overflow-y-auto pb-x2">
            {rows.map((row) => (
              <li key={row.id} className="min-w-0">
                <label className="flex min-h-11 cursor-pointer items-center gap-x2">
                  <Checkbox
                    checked={isOn(row)}
                    onCheckedChange={(value) => onToggleRow(row, value === true)}
                    aria-label={`${row.student.name} ${row.title}`}
                  />
                  <span className="min-w-0">
                    <span className="block truncate t4-regular text-fg-neutral">{row.student.name}</span>
                    {/* 같은 이름·같은 학생의 다른 청구서를 가릴 수 있게 좌석과 청구서 제목을 함께 보여 준다 */}
                    <span className="block truncate t3-regular text-fg-neutral-subtle">
                      {[row.student.seat, row.title, row.talk?.sentAt ? `${shortDate(row.talk.sentAt)} 발송` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
