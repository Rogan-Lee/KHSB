"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, PenLine, RefreshCw, Send, Sparkles } from "lucide-react";
import {
  discardInstructionDraftAction,
  draftParentInquiryReplyAction,
  regenerateInstructionDraftAction,
  replyParentInquiryAction,
  sendInstructionAction,
} from "@/actions/student-instructions";
import { INQUIRY_REPLY_MAX_LEN } from "@/lib/inquiry-reply";
import type { RequestThread } from "@/lib/parent-request-inbox";
import { INSTRUCTION_MAX_LEN, mentionsParent } from "@/lib/student-instruction-rules";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { copyParentReply, runAction } from "./instruction-panel";
import type { ReplySources } from "./request-detail";

type Mode = "reply" | "deliver";

/**
 * 대화 아래 입력 카드 — 학부모에게 답장 / 학생에게 전달을 한 칸에서 바꿔 가며 쓴다.
 * 화면에 고정하지 않고 대화 칸 아래 흐름에 둔다: 키보드가 열리면 브라우저가 포커스된 입력칸을 보이게 밀어 올린다.
 */
export function RequestComposer({
  thread,
  aiEnabled,
  sources,
  onSources,
  onChanged,
}: {
  thread: RequestThread;
  /** 문의 답변 AI 를 켰을 때만 답장 초안 버튼을 보인다 */
  aiEnabled: boolean;
  /** 이번에 쓴 답장 초안의 근거 문서 */
  sources: ReplySources | null;
  onSources: (sources: ReplySources) => void;
  onChanged: () => void;
}) {
  const { canReply } = thread;
  const [mode, setMode] = useState<Mode>(canReply && !thread.reply ? "reply" : "deliver");
  // 답장 — 이미 나간 답장이 있으면 그 글에서 고쳐 쓴다
  const [reply, setReply] = useState(thread.reply?.content ?? "");
  const [replyIsDraft, setReplyIsDraft] = useState(false);
  // 전달 사항 — 다시 쓰기·버리기 뒤 새로고침 전에 보내도 지운 초안 id 가 넘어가지 않게 따로 든다
  const [deliver, setDeliver] = useState(thread.draft?.content ?? "");
  const [draftId, setDraftId] = useState(thread.draft?.id);
  const [pending, startTransition] = useTransition();

  // 서버의 초안이 바뀌면 맞춘다 — 확인만 하면 초안이 지워지는데, 지워진 id 로 보내면 서버가 거절한다.
  // 새 초안이 생겼을 땐 쓰던 글이 없을 때만 받아 온다.
  const [seenDraftId, setSeenDraftId] = useState(thread.draft?.id);
  if (seenDraftId !== thread.draft?.id) {
    setSeenDraftId(thread.draft?.id);
    if (!thread.draft) setDraftId(undefined);
    else if (thread.draft.id !== draftId && !deliver.trim()) {
      setDraftId(thread.draft.id);
      setDeliver(thread.draft.content);
    }
  }

  const replying = mode === "reply";
  const text = replying ? reply : deliver;
  const maxLen = replying ? INQUIRY_REPLY_MAX_LEN : INSTRUCTION_MAX_LEN;
  const isDraft = replying ? replyIsDraft : !!draftId;
  // 전달한 글이 이미 있으면 서버가 전달 사항 초안을 다시 쓰지 않는다
  const canDraft = replying ? aiEnabled : thread.deliveries.length === 0;
  const warn = !replying && mentionsParent(deliver);
  // 이미 나간 답장과 같은 글은 다시 보내지 않는다 (학부모에게 알림이 또 간다)
  const unchanged = replying && reply.trim() === thread.reply?.content.trim();
  const canSend = !pending && !!text.trim() && !unchanged;

  function setText(value: string) {
    if (replying) {
      setReply(value);
      if (!value) setReplyIsDraft(false);
    } else setDeliver(value);
  }

  function draft() {
    startTransition(async () => {
      if (replying) {
        const made = await runAction(() => draftParentInquiryReplyAction(thread.id));
        if (!made) return;
        setReply(made.reply);
        setReplyIsDraft(true);
        onSources({ sources: made.sources, searched: made.searched });
      } else {
        const made = await runAction(() => regenerateInstructionDraftAction(thread.id));
        if (!made) return;
        setDeliver(made.content);
        setDraftId(made.id);
      }
      toast.success("AI 초안을 새로 썼어요");
    });
  }

  function discard() {
    if (!draftId) return;
    startTransition(async () => {
      // 성공이면 undefined(data 없음), 실패면 null
      if ((await runAction(() => discardInstructionDraftAction(draftId))) === null) return;
      setDeliver("");
      setDraftId(undefined);
      toast.success("초안을 버렸어요");
      onChanged();
    });
  }

  function send() {
    startTransition(async () => {
      if (replying) {
        if ((await runAction(() => replyParentInquiryAction({ requestId: thread.id, content: reply }))) === null) return;
        toast.success("답장을 보냈어요");
        setReplyIsDraft(false);
        // 답장 다음 할 일은 전달
        setMode("deliver");
      } else {
        const sent = await runAction(() =>
          sendInstructionAction({ studentId: thread.student.id, content: deliver, requestId: thread.id, draftId }),
        );
        if (!sent) return;
        const { replyText } = sent;
        if (replyText && !thread.parentInApp) {
          // 앱을 쓰지 않는 학부모 — 전달했다는 답장을 운영진이 직접 보낸다
          toast.success("학생에게 전달했어요", {
            description: "앱을 쓰지 않는 학부모예요. 답장을 직접 보낸 뒤 전달한 글에서 보냈어요로 기록해 주세요.",
            action: { label: "답장 복사", onClick: () => void copyParentReply(replyText) },
            duration: 15000,
          });
        } else {
          toast.success("학생에게 전달했어요");
        }
        setDeliver("");
        setDraftId(undefined);
      }
      onChanged();
    });
  }

  const hint = replying
    ? replyIsDraft && sources
      ? `근거 문서 ${sources.sources.length}개`
      : "학부모 앱에 운영진 답장으로 보여요"
    : warn
      ? "문장에 부모님을 떠올리게 하는 말이 있어요. 학생에게 그대로 보여요."
      : "학생에게는 학부모 요청이라는 게 보이지 않아요";

  return (
    <div className="shrink-0 border-t border-stroke-neutral-muted bg-bg-layer-default px-x3 pb-[calc(env(safe-area-inset-bottom)_+_var(--seed-dimension-x3))] pt-x3 md:px-x4">
      {canReply && (
        <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)} className="mb-x2">
          {/* 휴대폰에선 누르는 높이 44px */}
          <TabsList variant="segment" aria-label="보낼 곳">
            <TabsTrigger value="reply" disabled={pending} className="max-md:h-11">
              학부모에게 답장
            </TabsTrigger>
            <TabsTrigger value="deliver" disabled={pending} className="max-md:h-11">
              학생에게 전달
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      <div className="overflow-hidden rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default has-[textarea:focus-visible]:border-stroke-neutral-contrast">
        <div className="flex min-h-11 items-center gap-x1_5 bg-bg-layer-fill pl-x3 pr-x1_5">
          {isDraft ? (
            <Sparkles className="size-4 shrink-0 text-fg-brand" aria-hidden />
          ) : (
            <PenLine className="size-4 shrink-0 text-fg-neutral-subtle" aria-hidden />
          )}
          <span className="t4-bold text-fg-neutral">{isDraft ? "AI 응답 초안" : "직접 쓰기"}</span>
          <div className="ml-auto flex items-center gap-x1">
            {pending && <Loader2 className="size-4 animate-spin text-fg-neutral-subtle" aria-label="처리 중" />}
            {canDraft && (
              <Button type="button" variant="ghost" size="xs" onClick={draft} disabled={pending}>
                <RefreshCw aria-hidden />
                {isDraft ? "다시 쓰기" : "AI 초안 쓰기"}
              </Button>
            )}
          </div>
        </div>

        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
          // 빈 칸은 한 줄, 글이 늘면 따라 커진다 (field-sizing 을 모르는 브라우저는 두 줄 고정)
          rows={2}
          maxLength={maxLen}
          placeholder={replying ? "학부모에게 보낼 답장을 적어 주세요" : "학생에게 전달할 내용을 적어 주세요"}
          aria-label={replying ? "학부모에게 보낼 답장" : "학생에게 전달할 내용"}
          autoComplete="off"
          enterKeyHint="enter"
          disabled={pending}
          // 카드가 테두리 역할을 하므로 입력칸 자체의 선은 뺀다. 휴대폰에선 16px (iOS 확대 방지)
          className="field-sizing-content max-h-48 min-h-11 resize-none rounded-none bg-transparent shadow-none focus-visible:shadow-none disabled:bg-transparent t5-regular md:t4-regular"
        />

        <div className="flex flex-wrap items-center justify-end gap-x2 px-x3 pb-x2_5 pt-x1">
          <p
            className={cn("min-w-0 flex-1 basis-40 t3-regular", warn ? "t3-medium text-fg-critical" : "text-fg-neutral-subtle")}
            role={warn ? "alert" : undefined}
          >
            {hint}
          </p>
          <span className="shrink-0 t3-regular tabular-nums text-fg-neutral-subtle">
            {text.length}/{maxLen}
          </span>
          {!replying && draftId && (
            <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={pending}>
              초안 버리기
            </Button>
          )}
          <Button type="button" size="sm" onClick={send} disabled={!canSend}>
            <Send aria-hidden />
            {replying ? (thread.reply ? "답장 고쳐 보내기" : "전송하기") : "학생에게 전달"}
          </Button>
        </div>
      </div>
    </div>
  );
}
