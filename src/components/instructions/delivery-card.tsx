"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { confirmInstructionDoneAction } from "@/actions/student-instructions";
import type { Delivery } from "@/lib/parent-request-inbox";
import { StatusBadge } from "@/components/backoffice/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { runAction } from "./instruction-panel";
import { when } from "./request-steps";

/** 서버(confirmInstructionDone)와 같은 한도 */
const NOTE_MAX_LEN = 200;

/**
 * 학생에게 전달한 글 한 건 — 누가 언제 전달했고, 학생이 확인했는지, 운영진이 이행을 확인했는지.
 * 학부모 요청 대화 안과 "바로 전달" 탭이 같이 쓴다.
 */
export function DeliveryCard({ delivery: d, onChanged }: { delivery: Delivery; onChanged: () => void }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();

  function confirm(undo: boolean) {
    startTransition(async () => {
      const input = undo ? { id: d.id, undo } : { id: d.id, note: note.trim() || undefined };
      // 성공이면 undefined(data 없음), 실패면 null
      if ((await runAction(() => confirmInstructionDoneAction(input))) === null) return;
      toast.success(undo ? "이행 확인을 취소했어요" : "이행을 확인했어요");
      setNoteOpen(false);
      setNote("");
      onChanged();
    });
  }

  return (
    <article className="@container overflow-hidden rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
      <header className="flex flex-wrap items-center gap-x-x2 gap-y-x1 border-b border-stroke-neutral-muted bg-bg-layer-fill px-x4 py-x2_5">
        <StatusBadge tone="info">학생에게 전달</StatusBadge>
        <span className="t3-medium text-fg-neutral-muted">{d.sentByName}</span>
        {/* 아직 안 된 단계는 눈에 띄게 — 지금 막힌 단계만 빨갛게 */}
        <p className="w-full t3-regular tabular-nums text-fg-neutral-subtle @md:ml-auto @md:w-auto">
          {when(d.sentAt, d.sentAt)} 전달 ·{" "}
          {d.ackedAt ? (
            `${when(d.ackedAt, d.sentAt)} 학생 확인`
          ) : (
            <span className={d.doneAt ? undefined : "t3-medium text-fg-critical"}>학생 확인 전</span>
          )}{" "}
          ·{" "}
          {d.doneAt ? (
            `${when(d.doneAt, d.sentAt)} 이행 확인`
          ) : (
            <span className={d.ackedAt ? "t3-medium text-fg-critical" : undefined}>이행 확인 전</span>
          )}
        </p>
      </header>

      <p className="whitespace-pre-wrap break-words px-x4 py-x3 t4-regular text-fg-neutral">{d.content}</p>

      <footer className="border-t border-stroke-neutral-muted px-x4 py-x2_5">
        {d.doneAt ? (
          <div className="flex flex-wrap items-center gap-x2">
            <p className="flex min-w-0 flex-1 basis-40 items-start gap-x1_5 t3-regular text-fg-neutral-muted">
              <Check className="mt-x0_5 size-4 shrink-0 text-fg-positive" aria-hidden />
              <span className="min-w-0 break-words">
                <span className="t3-medium text-fg-neutral">{d.doneByName ?? "운영진"}</span>
                {d.doneNote && ` · ${d.doneNote}`}
              </span>
            </p>
            <Button type="button" variant="ghost" size="xs" onClick={() => confirm(true)} disabled={pending}>
              {pending ? "취소하는 중…" : "이행 확인 취소"}
            </Button>
          </div>
        ) : noteOpen ? (
          <form
            className="flex flex-wrap items-center gap-x2"
            onSubmit={(e) => {
              e.preventDefault();
              confirm(false);
            }}
          >
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
              type="text"
              maxLength={NOTE_MAX_LEN}
              placeholder="메모 (선택)"
              aria-label="이행 확인 메모"
              autoComplete="off"
              enterKeyHint="done"
              autoFocus
              disabled={pending}
              // 휴대폰에선 16px (iOS 확대 방지)
              className="min-w-0 flex-1 basis-48 t5-regular md:t4-regular"
            />
            <div className="ml-auto flex items-center gap-x2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setNoteOpen(false)} disabled={pending}>
                취소
              </Button>
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? "확인하는 중…" : "확인 완료"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x2">
            <p className="t3-regular text-fg-neutral-subtle">학생이 실제로 했는지 보고 남겨 주세요.</p>
            <Button type="button" variant="secondary" size="sm" onClick={() => setNoteOpen(true)}>
              이행 확인
            </Button>
          </div>
        )}
      </footer>
    </article>
  );
}
