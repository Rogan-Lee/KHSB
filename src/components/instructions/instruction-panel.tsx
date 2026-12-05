"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronDown, Copy, NotebookPen, Reply, Send, SendHorizontal } from "lucide-react";
import {
  recordInstructionResultAction,
  recordParentReplyAction,
  sendInstructionAction,
} from "@/actions/student-instructions";
import { channelLabel, isResultDue, REPLY_MAX_LEN, RESULT_MAX_LEN } from "@/lib/guidance-request";
import type { StaffInstructionView } from "@/lib/student-instructions";
import { INSTRUCTION_MAX_LEN, mentionsParent } from "@/lib/student-instruction-rules";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { CountBadge, EmptyState, SectionLink, StatusBadge } from "@/components/backoffice/ui";
import { cn } from "@/lib/utils";

// 학생에게 전달 — 학생 상세·멘토링 상세 패널과 소통 › 학부모 요청 화면(request-inbox)이 같이 쓰는 조각.
// 원장 결정: 학생에게는 학부모 요청이라는 사실이 보이지 않는다. 원본 요청은 운영진 화면에만 그린다.

export type InstructionStudentOption = { id: string; name: string; grade: string };

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** 서버 액션 결과를 토스트로 알린다 — 성공이면 data, 아니면 null */
export async function runAction<T>(action: () => Promise<ActionResult<T>>): Promise<T | null> {
  try {
    const res = await action();
    if (res.ok) return res.data;
    toast.error(res.error);
  } catch {
    toast.error("처리하지 못했어요. 잠시 뒤 다시 시도해 주세요");
  }
  return null;
}

export function fmt(iso: string): string {
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 학부모에게 보낼 답장 글을 클립보드에 — 앱을 쓰지 않는 학부모에게 카카오톡·문자로 붙여 넣는다 */
export async function copyParentReply(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("답장을 복사했어요. 카카오톡이나 문자에 붙여 넣어 주세요");
  } catch {
    toast.error("복사하지 못했어요. 브라우저 권한을 확인해 주세요");
  }
}

/** 운영진이 대신 등록한 요청을 받은 경로 (카카오톡·문자·전화) — 학부모가 앱에서 쓴 요청이면 그리지 않는다 */
export function ChannelBadge({ channel }: { channel: string | null }) {
  const label = channelLabel(channel);
  return label ? <StatusBadge tone="gray">{label}</StatusBadge> : null;
}

const KIND_RE = /^\[([^\]]{1,10})\]\s*/;

/** 학부모 요청 원문 — 앞의 [종류] 머리말은 작은 라벨로 */
export function RequestText({ text, className }: { text: string; className?: string }) {
  const m = text.match(KIND_RE);
  return (
    <p className={cn("whitespace-pre-wrap break-words t4-regular text-fg-neutral", className)}>
      {m && (
        <StatusBadge tone="gray" className="mr-x1_5 align-middle">
          {m[1]}
        </StatusBadge>
      )}
      {m ? text.slice(m[0].length) : text}
    </p>
  );
}

/** 전달 사항 입력칸 — 글자 수 + 학생에게 보이는 방식 안내(부모님을 떠올리게 하는 말이 있으면 경고) */
export function InstructionField({
  value,
  onChange,
  disabled,
  placeholder = "학생에게 전달할 내용을 적어 주세요",
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const warn = mentionsParent(value);
  return (
    <div className="flex flex-col gap-x1_5">
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
        rows={3}
        maxLength={INSTRUCTION_MAX_LEN}
        placeholder={placeholder}
        aria-label="학생에게 전달할 내용"
        autoComplete="off"
        enterKeyHint="enter"
        disabled={disabled}
        // 휴대폰에선 16px (iOS 확대 방지)
        className="resize-none t5-regular md:t4-regular"
      />
      <div className="flex items-start justify-between gap-x2 t3-regular">
        <p className={warn ? "t3-medium text-fg-critical" : "text-fg-neutral-subtle"} role={warn ? "alert" : undefined}>
          {warn
            ? "문장에 부모님을 떠올리게 하는 말이 있어요. 학생에게 그대로 보여요."
            : "학생에게는 학부모 요청이라는 게 보이지 않아요. 보낸 사람 이름으로만 전달돼요."}
        </p>
        <span className="shrink-0 tabular-nums text-fg-neutral-subtle">
          {value.length}/{INSTRUCTION_MAX_LEN}
        </span>
      </div>
    </div>
  );
}

/** 바로 전달 — studentId 를 주면 그 학생 고정, students 를 주면 학생을 고른다 */
export function DirectInstructionForm({
  studentId: fixedStudentId,
  students,
  onSent,
}: {
  studentId?: string;
  students?: InstructionStudentOption[];
  /** 전달한 뒤 (대화 상자 닫기 등) */
  onSent?: () => void;
}) {
  const router = useRouter();
  const [studentId, setStudentId] = useState(fixedStudentId ?? "");
  const [content, setContent] = useState("");
  const [pending, startTransition] = useTransition();

  function send() {
    if (!studentId) return void toast.error("학생을 골라 주세요");
    startTransition(async () => {
      const item = await runAction(() => sendInstructionAction({ studentId, content }));
      if (!item) return;
      toast.success(`${item.student.name} 학생에게 전달했어요`);
      setContent("");
      router.refresh();
      onSent?.();
    });
  }

  return (
    <div className="flex flex-col gap-x3">
      {students && (
        <Combobox
          items={students.map((s) => ({ value: s.id, label: s.name, subLabel: s.grade }))}
          value={studentId}
          onChange={setStudentId}
          placeholder="학생 선택"
          searchPlaceholder="이름 검색..."
          emptyMessage="학생을 찾을 수 없습니다"
          disabled={pending}
        />
      )}
      <InstructionField value={content} onChange={setContent} disabled={pending} />
      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={send} disabled={pending || !studentId || !content.trim()}>
          <Send aria-hidden />
          {pending ? "전달하는 중…" : "학생에게 전달"}
        </Button>
      </div>
    </div>
  );
}

/**
 * 전달한 글 아래 — 이후 경과(남기기·고치기)와 학부모에게 직접 보낸 답장(글 복사·보냈어요 기록).
 * 학부모 요청으로 전달한 글에만 그린다 (바로 전달한 글은 알릴 학부모가 없다).
 * 직접 보낼 답장: 만들어 둔 글을 고쳐 써서 카카오톡·문자로 보내고, 보냈어요를 누르면 보낸 글·사람·시각이 남는다.
 * 학생 상세·멘토링 상세(SentInstruction)와 학부모 요청 화면(delivery-card)이 같이 쓴다.
 */
export function DeliveryFollowUp({
  item,
  onChanged,
  className,
}: {
  item: StaffInstructionView;
  /** 저장한 뒤 — 화면을 새로 읽는다 */
  onChanged: () => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(item.result?.note ?? "");
  const [replying, setReplying] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [pending, startTransition] = useTransition();
  const { request, result, reply, replyDue, replyText } = item;
  if (!request) return null;

  function openReply() {
    // 지금 상태(학생 확인·이후 경과)가 들어간 글에서 시작한다
    setReplyDraft(replyText ?? "");
    setReplying(true);
  }

  function saveReply() {
    startTransition(async () => {
      const saved = await runAction(() => recordParentReplyAction({ id: item.id, text: replyDraft }));
      if (!saved) return;
      toast.success("답장을 보낸 것으로 기록했어요");
      setReplying(false);
      onChanged();
    });
  }

  function saveResult() {
    startTransition(async () => {
      const saved = await runAction(() => recordInstructionResultAction({ id: item.id, note }));
      if (!saved) return;
      toast.success(
        result
          ? "이후 경과를 고쳤어요"
          : saved.request?.parentInApp
            ? "이후 경과를 남겼어요. 학부모 앱으로 알렸어요"
            : "이후 경과를 남겼어요. 학부모에게 답장으로 직접 알려 주세요",
      );
      setEditing(false);
      onChanged();
    });
  }

  return (
    <div className={cn("flex flex-col gap-x2", className)}>
      {result && !editing && (
        <div className="rounded-r2 bg-bg-layer-fill px-x3 py-x2_5">
          <p className="t3-medium text-fg-neutral-muted">이후 경과</p>
          <p className="mt-x0_5 whitespace-pre-wrap break-words t4-regular text-fg-neutral">{result.note}</p>
          <p className="mt-x1 t3-regular tabular-nums text-fg-neutral-subtle">
            {result.byName ?? "운영진"}
            {result.at && ` · ${fmt(result.at)}`}
          </p>
        </div>
      )}

      {editing && (
        <div className="flex flex-col gap-x1_5">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
            rows={2}
            maxLength={RESULT_MAX_LEN}
            placeholder="예: 이번 주는 자습 시작할 때마다 단어 시험을 봤어요."
            aria-label="이후 경과"
            autoComplete="off"
            enterKeyHint="enter"
            autoFocus
            disabled={pending}
            // 휴대폰에선 16px (iOS 확대 방지)
            className="resize-none t5-regular md:t4-regular"
          />
          <div className="flex flex-wrap items-center gap-x2">
            <p className="mr-auto t3-regular text-fg-neutral-subtle">
              요청한 학부모에게 전달돼요. 학생에게는 보이지 않아요.
            </p>
            <span className="shrink-0 t3-regular tabular-nums text-fg-neutral-subtle">
              {note.length}/{RESULT_MAX_LEN}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={pending}>
              취소
            </Button>
            <Button type="button" size="sm" onClick={saveResult} disabled={pending || note.trim().length < 2}>
              {pending ? "저장 중…" : "경과 저장"}
            </Button>
          </div>
        </div>
      )}

      {replying && (
        <div className="flex flex-col gap-x1_5">
          <Textarea
            value={replyDraft}
            onChange={(e) => setReplyDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
            rows={7}
            maxLength={REPLY_MAX_LEN}
            // 아래 입력 카드의 앱 답장("학부모에게 보낼 답장")과 이름이 겹치지 않게 한다
            aria-label="학부모에게 직접 보낼 답장"
            autoComplete="off"
            enterKeyHint="enter"
            disabled={pending}
            // 휴대폰에선 16px (iOS 확대 방지)
            className="resize-none t5-regular md:t4-regular"
          />
          <p className="t3-regular text-fg-neutral-subtle">
            고쳐 써도 돼요. 카카오톡·문자로 보낸 뒤 보냈어요를 누르면 보낸 글과 시각이 기록돼요.
          </p>
          <div className="flex flex-wrap items-center justify-end gap-x2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setReplying(false)} disabled={pending}>
              취소
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void copyParentReply(replyDraft)}
              disabled={pending || !replyDraft.trim()}
            >
              <Copy aria-hidden />
              복사
            </Button>
            <Button type="button" size="sm" onClick={saveReply} disabled={pending || replyDraft.trim().length < 2}>
              {pending ? "기록 중…" : "보냈어요"}
            </Button>
          </div>
        </div>
      )}

      {!editing && !replying && (
        <div className="flex flex-wrap items-center gap-x2">
          <Button type="button" variant="secondary" size="sm" onClick={() => setEditing(true)}>
            <NotebookPen aria-hidden />
            {result ? "이후 경과 고치기" : "이후 경과 남기기"}
          </Button>
          {replyText && (
            <Button type="button" variant={replyDue ? "default" : "secondary"} size="sm" onClick={openReply}>
              <Reply aria-hidden />
              답장 직접 보내기
            </Button>
          )}
          {replyDue && (
            <p className="t3-regular text-fg-neutral-subtle">
              {reply
                ? "지난 답장 뒤에 새 내용이 생겼어요. 답장을 다시 보내 주세요."
                : "앱을 쓰지 않는 학부모예요. 답장을 직접 보내고 기록해 주세요."}
            </p>
          )}
        </div>
      )}

      {reply && !replying && (
        <details className="group">
          <summary className="inline-flex cursor-pointer list-none items-center gap-x1 rounded-r2 t3-medium tabular-nums text-fg-neutral-subtle outline-none hover:text-fg-neutral focus-visible:ring-2 focus-visible:ring-stroke-focus-ring [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
            직접 보낸 답장 · {reply.byName ?? "운영진"} · {fmt(reply.at)}
          </summary>
          <p className="mt-x1_5 whitespace-pre-wrap break-words rounded-r2 bg-bg-layer-fill px-x3 py-x2_5 t3-regular text-fg-neutral-muted">
            {reply.text}
          </p>
        </details>
      )}
    </div>
  );
}

/** 전달한 글 한 건 — 전달한 사람·시각, 학생 확인 여부, 이후 경과, 직접 보낸 답장, 출처(학부모 요청 원문은 접어 둔다) */
export function SentInstruction({ item, showStudent = false }: { item: StaffInstructionView; showStudent?: boolean }) {
  const router = useRouter();
  const { request } = item;

  return (
    <li className="py-x3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x1_5">
        <StatusBadge tone={request ? "warn" : "gray"}>{request ? "학부모 요청" : "바로 전달"}</StatusBadge>
        {request && <ChannelBadge channel={request.channel} />}
        {showStudent && (
          <Link
            href={`/students/${item.student.id}`}
            className="ml-x0_5 t4-medium text-fg-neutral underline-offset-4 hover:underline"
          >
            {item.student.name}
            <span className="ml-x1 t3-regular text-fg-neutral-subtle">{item.student.grade}</span>
          </Link>
        )}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-x1_5">
          {item.replyDue && <StatusBadge tone="warn">답장 보낼 때</StatusBadge>}
          {isResultDue(item) && <StatusBadge tone="warn">경과 남길 때</StatusBadge>}
          {item.ackedAt ? (
            <StatusBadge tone="ok">학생 확인 {fmt(item.ackedAt)}</StatusBadge>
          ) : (
            <StatusBadge tone="warn">학생 확인 전</StatusBadge>
          )}
        </span>
      </div>
      <p className="mt-x1_5 whitespace-pre-wrap break-words t4-regular text-fg-neutral">{item.content}</p>
      <p className="mt-x1 t3-regular tabular-nums text-fg-neutral-subtle">
        {item.sentByName ?? "운영진"} · {fmt(item.sentAt ?? item.createdAt)} 전달함
      </p>

      <DeliveryFollowUp item={item} onChanged={() => router.refresh()} className="mt-x2" />

      {request && (
        <details className="group mt-x2">
          <summary className="inline-flex cursor-pointer list-none items-center gap-x1 rounded-r2 t3-medium text-fg-neutral-subtle outline-none hover:text-fg-neutral focus-visible:ring-2 focus-visible:ring-stroke-focus-ring [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
            학부모 요청 원문
          </summary>
          <div className="mt-x1_5 rounded-r2 bg-bg-layer-fill px-x3 py-x2_5">
            <p className="t3-regular tabular-nums text-fg-neutral-subtle">
              {request.createdByName} · {fmt(request.createdAt)}
            </p>
            <RequestText text={request.content} className="mt-x1 text-fg-neutral-muted" />
          </div>
        </details>
      )}
    </li>
  );
}

/** 학생 상세·멘토링 상세 — 이 학생에게 전달한 글 + 바로 전달 */
export function InstructionPanel({
  studentId,
  studentName,
  items,
}: {
  studentId: string;
  studentName: string;
  items: StaffInstructionView[];
}) {
  const unacked = items.filter((i) => !i.ackedAt).length;
  return (
    <div className="flex flex-col gap-x4">
      <div className="flex items-center justify-between gap-x2">
        <div className="flex min-w-0 items-center gap-x1_5">
          <span className="t4-bold text-fg-neutral">전달 사항</span>
          <CountBadge count={unacked} />
        </div>
        <SectionLink href="/instructions">학부모 요청 처리하기</SectionLink>
      </div>

      <DirectInstructionForm studentId={studentId} />

      {items.length === 0 ? (
        <EmptyState compact icon={SendHorizontal} title={`${studentName} 학생에게 전달한 내용이 없어요`} />
      ) : (
        <ul className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted pt-x3">
          {items.map((item) => (
            <SentInstruction key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}
