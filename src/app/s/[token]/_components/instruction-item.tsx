"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCheck, CircleCheck } from "lucide-react";
import { ackMyInstruction } from "@/actions/student-instructions";
import type { StudentInstructionView } from "@/lib/student-instructions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/portal/ui";

function fmtDate(iso: string, withTime = true): string {
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    ...(withTime && { hour: "2-digit", minute: "2-digit", hour12: false }),
  });
}

/**
 * 선생님 전달 사항 한 건 + [확인했어요]. 카드(Section)는 쓰는 쪽이 감싼다 (홈 카드 · 전달 사항 목록 공용).
 * 선생님이 이행을 확인했으면 그 사실과 날짜만 보여 준다 (메모·확인한 사람은 서버가 주지 않는다).
 */
export function InstructionItem({
  token,
  item,
  className,
}: {
  token: string;
  item: StudentInstructionView;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const acked = !!item.ackedAt;

  function ack() {
    startTransition(async () => {
      const res = await ackMyInstruction({ studentToken: token, id: item.id });
      if (!res.ok) return void toast.error(res.error);
      router.refresh();
    });
  }

  return (
    <div className={className}>
      <p
        className={cn(
          "whitespace-pre-wrap break-words",
          acked ? "t5-regular text-fg-neutral-muted" : "t5-bold text-fg-neutral"
        )}
      >
        {item.content}
      </p>
      <p className="mt-x1_5 t3-regular text-fg-neutral-subtle tabular-nums">
        {item.sentByName ?? "담당"} 선생님
        {item.sentAt && ` · ${fmtDate(item.sentAt)}`}
      </p>
      {(acked || item.doneAt) && (
        <div className="mt-x3 flex flex-col gap-x1 t4-medium text-fg-positive tabular-nums">
          {acked && (
            <p className="flex items-center gap-x1">
              <CircleCheck className="size-x4 shrink-0" strokeWidth={2.2} />
              확인함 · {fmtDate(item.ackedAt!)}
            </p>
          )}
          {item.doneAt && (
            <p className="flex items-center gap-x1">
              <CheckCheck className="size-x4 shrink-0" strokeWidth={2.2} />
              선생님이 이행을 확인했어요 · {fmtDate(item.doneAt, false)}
            </p>
          )}
        </div>
      )}
      {/* 이행 확인이 먼저 찍혀도 본인 확인은 따로 남긴다 — 안 누르면 배지가 계속 남는다 */}
      {!acked && (
        <Button variant="primary" size="md" block loading={pending} onClick={ack} className="mt-x4">
          확인했어요
        </Button>
      )}
    </div>
  );
}
