"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarClock, Moon, Wifi, Check, X, type LucideIcon } from "lucide-react";
import { decideNap, type StaffNapView } from "@/actions/nap";
import { decideNetworkRequest, type StaffNetworkRequestView } from "@/actions/network-requests";
import { decideVocabDeferralAction, type StaffDeferralView } from "@/actions/vocab-deferral-approvals";
import { NETWORK_KIND_LABELS } from "@/lib/network-requests";
import { useStickyState } from "@/hooks/use-sticky-state";
import { matchesSearch } from "@/lib/utils";
import type { NapStatus } from "@/generated/prisma/enums";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, LinkTabs, SearchField, Section, StatusBadge, Toolbar, type Tone } from "@/components/backoffice/ui";
import { useConfirmDialog } from "@/components/suggestions/use-confirm-dialog";

const STATUS_LABEL: Record<NapStatus, string> = {
  PENDING: "대기",
  APPROVED: "승인",
  REJECTED: "거절",
};
const STATUS_TONE: Record<NapStatus, Tone> = {
  PENDING: "warn",
  APPROVED: "ok",
  REJECTED: "bad",
};

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
/** "YYYY-MM-DD" → "11/20(금)" */
function fmtDay(d: string): string {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${WEEKDAY[dow]})`;
}

const REQUESTER_LABEL: Record<string, string> = { STUDENT: "학생", PARENT: "학부모", STAFF: "직원" };

function RequestStatus({ status }: { status: NapStatus }) {
  return <StatusBadge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</StatusBadge>;
}

function DecideButtons({
  pending,
  onDecide,
}: {
  pending: boolean;
  onDecide: (decision: "approve" | "reject") => void;
}) {
  return (
    <div className="flex shrink-0 gap-x2">
      <Button size="sm" disabled={pending} onClick={() => onDecide("approve")} className="flex-1 sm:flex-none">
        <Check /> 승인
      </Button>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => onDecide("reject")} className="flex-1 sm:flex-none">
        <X /> 거절
      </Button>
    </div>
  );
}

/** 대기/처리 완료 두 묶음으로 나눠 보여 준다 (순서는 서버 정렬 유지) */
function Groups<T extends { id: string; status: NapStatus }>({
  rows,
  render,
  icon,
  emptyTitle,
  emptyDescription,
}: {
  rows: T[];
  render: (row: T) => React.ReactNode;
  icon: LucideIcon;
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
        <EmptyState icon={icon} title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }
  const pendingRows = rows.filter((r) => r.status === "PENDING");
  const doneRows = rows.filter((r) => r.status !== "PENDING");
  return (
    <div className="flex flex-col gap-x6">
      <Section title="처리 대기" count={pendingRows.length} flush className="overflow-hidden">
        {pendingRows.length === 0 ? (
          <div className="border-t border-stroke-neutral-muted">
            <EmptyState compact icon={Check} title="기다리는 신청이 없어요" description="새 신청이 들어오면 여기에 먼저 보여요." />
          </div>
        ) : (
          <ul className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
            {pendingRows.map(render)}
          </ul>
        )}
      </Section>
      {doneRows.length > 0 && (
        <Section title="처리 완료" count={doneRows.length} flush className="overflow-hidden">
          <ul className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
            {doneRows.map(render)}
          </ul>
        </Section>
      )}
    </div>
  );
}

type Kind = "nap" | "network" | "vocab";

export function ApprovalsBoard({
  tab,
  naps,
  networkRequests,
  vocabDeferrals,
}: {
  tab: Kind;
  naps: StaffNapView[];
  networkRequests: StaffNetworkRequestView[];
  vocabDeferrals: StaffDeferralView[];
}) {
  const router = useRouter();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const { confirm, dialog } = useConfirmDialog();
  // 쪽잠·네트워크·영단어 탭이 같은 검색어를 쓴다
  const [query, setQuery] = useStickyState("approvals:query", "");
  const searching = query.trim() !== "";
  const shownNaps = naps.filter((n) => matchesSearch(query, n.student.name, n.student.grade));
  const shownNetwork = networkRequests.filter((r) => matchesSearch(query, r.student.name, r.student.grade));
  const shownVocab = vocabDeferrals.filter((r) => matchesSearch(query, r.student.name, r.student.grade));

  const napPending = naps.filter((n) => n.status === "PENDING").length;
  const netPending = networkRequests.filter((r) => r.status === "PENDING").length;
  const vocabPending = vocabDeferrals.filter((r) => r.status === "PENDING").length;

  function decide(kind: Kind, id: string, decision: "approve" | "reject") {
    setBusyId(id);
    startTransition(async () => {
      try {
        if (kind === "nap") await decideNap(id, decision, notes[id]);
        else if (kind === "network") await decideNetworkRequest(id, decision);
        else await decideVocabDeferralAction(id, decision);
        toast.success(decision === "approve" ? "승인했어요" : "거절했어요");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "처리에 실패했어요");
      } finally {
        setBusyId(null);
      }
    });
  }

  // 거절은 되돌릴 수 없어 한 번 더 확인한다. 승인은 바로 처리.
  async function decideWithConfirm(
    kind: Kind,
    id: string,
    decision: "approve" | "reject",
    who: string,
  ) {
    if (decision === "reject") {
      const ok = await confirm({
        title: `${who} 학생의 신청을 거절할까요?`,
        description:
          kind === "nap"
            ? "입력한 메모가 있으면 함께 남아요."
            : kind === "network"
              ? "거절하면 차단이 풀리지 않아요."
              : "거절하면 일정이 그대로예요. 그날 안 본 시험은 밀린 과제로 남아요.",
        confirmLabel: "거절",
        destructive: true,
      });
      if (!ok) return;
    }
    decide(kind, id, decision);
  }

  return (
    <div>
      {/* 탭 */}
      <LinkTabs
        current={tab}
        items={[
          { value: "nap", label: "쪽잠", href: "/approvals", count: napPending },
          { value: "network", label: "네트워크", href: "/approvals?tab=network", count: netPending },
          { value: "vocab", label: "영단어 연기", href: "/approvals?tab=vocab", count: vocabPending },
        ]}
      />

      <Toolbar>
        <SearchField
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery("")}
          placeholder="이름·학년 검색"
          aria-label="학생 검색"
        />
      </Toolbar>

      {tab === "vocab" ? (
        <Groups
          rows={shownVocab}
          icon={CalendarClock}
          emptyTitle={searching && vocabDeferrals.length > 0 ? "검색 결과가 없어요" : "영단어 시험 연기 신청이 없어요"}
          emptyDescription={
            searching && vocabDeferrals.length > 0
              ? "이름이나 학년을 다시 확인해 주세요."
              : "학생·학부모가 앱이나 포털에서 연기를 신청하면 여기에 모여요."
          }
          render={(r) => (
            <li key={r.id} className="flex flex-col gap-x3 px-x5 py-x4 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x2">
                  <RequestStatus status={r.status} />
                  <span className="t4-bold text-fg-neutral">{r.student.name}</span>
                  <span className="t3-regular text-fg-neutral-subtle">{r.student.grade}</span>
                  <span className="t4-medium tabular-nums text-fg-neutral">
                    {r.fromDate === r.toDate ? fmtDay(r.fromDate) : `${fmtDay(r.fromDate)} ~ ${fmtDay(r.toDate)}`}
                  </span>
                  <span className="ml-auto t3-regular tabular-nums text-fg-neutral-subtle">
                    {REQUESTER_LABEL[r.requestedBy] ?? r.requestedBy}
                    {r.requesterName ? ` ${r.requesterName}` : ""} · 신청 {fmtDateTime(r.createdAt)}
                  </span>
                </div>
                <p className="mt-x1_5 t4-regular text-fg-neutral-muted">{r.reason}</p>
                {r.status !== "PENDING" && (
                  <p className="mt-x1_5 t3-regular text-fg-neutral-subtle">
                    {r.decidedByName ?? "-"} 처리
                    {r.status === "APPROVED" ? " · 이후 시험 일정이 밀렸어요" : ""}
                  </p>
                )}
              </div>
              {r.status === "PENDING" && (
                <DecideButtons
                  pending={busyId === r.id}
                  onDecide={(d) => decideWithConfirm("vocab", r.id, d, r.student.name)}
                />
              )}
            </li>
          )}
        />
      ) : tab === "nap" ? (
        <Groups
          rows={shownNaps}
          icon={Moon}
          emptyTitle={searching && naps.length > 0 ? "검색 결과가 없어요" : "오늘 쪽잠 신청이 없어요"}
          emptyDescription={
            searching && naps.length > 0
              ? "이름이나 학년을 다시 확인해 주세요."
              : "학생이 포털에서 쪽잠을 신청하면 여기에 모여요."
          }
          render={(n) => (
            <li key={n.id} className="flex flex-col gap-x3 px-x5 py-x4">
              <div className="flex flex-wrap items-center gap-x2">
                <RequestStatus status={n.status} />
                <span className="t4-bold text-fg-neutral">{n.student.name}</span>
                <span className="t3-regular text-fg-neutral-subtle">{n.student.grade}</span>
                <span className="t4-medium tabular-nums text-fg-neutral">
                  {n.startTime} · {n.durationMin}분
                </span>
                <span className="ml-auto t3-regular tabular-nums text-fg-neutral-subtle">
                  신청 {fmtDateTime(n.createdAt)}
                </span>
              </div>
              {n.status === "PENDING" ? (
                <div className="flex flex-col gap-x2 sm:flex-row sm:items-center">
                  <Input
                    value={notes[n.id] ?? ""}
                    onChange={(e) => setNotes((p) => ({ ...p, [n.id]: e.target.value }))}
                    placeholder="메모 (선택)"
                    aria-label={`${n.student.name} 쪽잠 메모`}
                    maxLength={200}
                    className="h-9 min-w-0 flex-1"
                  />
                  <DecideButtons
                    pending={busyId === n.id}
                    onDecide={(d) => decideWithConfirm("nap", n.id, d, n.student.name)}
                  />
                </div>
              ) : (
                <p className="t3-regular text-fg-neutral-subtle">
                  {n.decidedByName ?? "-"} 처리{n.note ? ` · ${n.note}` : ""}
                </p>
              )}
            </li>
          )}
        />
      ) : (
        <Groups
          rows={shownNetwork}
          icon={Wifi}
          emptyTitle={searching && networkRequests.length > 0 ? "검색 결과가 없어요" : "네트워크 사용 신청이 없어요"}
          emptyDescription={
            searching && networkRequests.length > 0
              ? "이름이나 학년을 다시 확인해 주세요."
              : "학생이 포털에서 사이트·앱 사용을 신청하면 여기에 모여요."
          }
          render={(r) => (
            <li key={r.id} className="flex flex-col gap-x3 px-x5 py-x4 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x2">
                  <RequestStatus status={r.status} />
                  <StatusBadge tone="gray">{NETWORK_KIND_LABELS[r.kind]}</StatusBadge>
                  <span className="t4-bold text-fg-neutral">{r.student.name}</span>
                  <span className="t3-regular text-fg-neutral-subtle">{r.student.grade}</span>
                  {r.target && <span className="t4-medium text-fg-neutral">{r.target}</span>}
                </div>
                <p className="mt-x1 t3-regular tabular-nums text-fg-neutral-subtle">
                  {fmtDateTime(r.startAt)} ~ {fmtDateTime(r.endAt)}
                </p>
                <p className="mt-x1_5 t4-regular text-fg-neutral-muted">{r.reason}</p>
                {r.status !== "PENDING" && (
                  <p className="mt-x1_5 t3-regular text-fg-neutral-subtle">
                    {r.decidedByName ?? "-"} 처리
                    {r.status === "APPROVED" && r.appliedAt
                      ? ` · 정책 적용 ${fmtDateTime(r.appliedAt)}`
                      : ""}
                  </p>
                )}
                {/* 학생이 적은 앱 이름·주소를 못 알아본 승인 — 사용 시간이 남아 있을 때만 안내 */}
                {r.needsManualApply && (
                  <p className="mt-x1_5 t3-regular text-fg-warning">
                    자동으로 풀리지 않았어요.{" "}
                    <Link href="/access-control?tab=overrides" className="underline underline-offset-2">
                      사용 통제
                    </Link>
                    에서 일시 허용을 직접 만들어 주세요.
                  </p>
                )}
              </div>
              {r.status === "PENDING" && (
                <DecideButtons
                  pending={busyId === r.id}
                  onDecide={(d) => decideWithConfirm("network", r.id, d, r.student.name)}
                />
              )}
            </li>
          )}
        />
      )}
      {dialog}
    </div>
  );
}
