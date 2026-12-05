"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardPaste, Inbox, Loader2, RefreshCw, Reply, Search, Send, SendHorizontal } from "lucide-react";
import {
  createPastedRequestAction,
  discardInstructionDraftAction,
  draftParentInquiryReplyAction,
  regenerateInstructionDraftAction,
  replyParentInquiryAction,
  sendInstructionAction,
} from "@/actions/student-instructions";
import { checkCommunication } from "@/actions/communications";
import {
  cleanPastedMessage,
  guessStudentId,
  PASTED_REQUEST_MAX_LEN,
  REQUEST_CHANNELS,
  type RequestChannel,
} from "@/lib/guidance-request";
import { AI_SENDER_NAME, INQUIRY_REPLY_MAX_LEN } from "@/lib/inquiry-reply";
import type { InstructionInbox } from "@/lib/student-instructions";
import { useStickyState } from "@/hooks/use-sticky-state";
import { matchesSearch } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, FilterChip, SearchField, Section, StatusBadge, Toolbar } from "@/components/backoffice/ui";
import {
  ChannelBadge,
  copyParentReply,
  DirectInstructionForm,
  fmt,
  InstructionField,
  RequestText,
  runAction,
  SentInstruction,
  type InstructionStudentOption,
} from "./instruction-panel";

type PendingRequest = InstructionInbox["pending"][number];
/** 학생별 앱에 연결된 학부모 (AuthUser.id · 표시 이름) */
export type ParentOptions = Record<string, { id: string; label: string }[]>;

export function InstructionBoard({
  inbox,
  students,
  parentsByStudent,
  aiEnabled = false,
}: {
  inbox: InstructionInbox;
  students: InstructionStudentOption[];
  parentsByStudent: ParentOptions;
  /** 문의 답변 AI 를 켰을 때만 답장 초안 버튼을 보인다 */
  aiEnabled?: boolean;
}) {
  const [query, setQuery] = useStickyState("instructions:query", "");
  const pendingMatch = (item: PendingRequest) => matchesSearch(query, item.student.name, item.content);
  const shownPendingCount = inbox.pending.filter(pendingMatch).length;
  const shownSent = inbox.sent.filter((item) => matchesSearch(query, item.student.name, item.content));

  return (
    <div className="flex flex-col gap-x8">
      <Toolbar className="mb-0">
        <SearchField
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery("")}
          placeholder="이름·내용 검색"
          aria-label="학생 검색"
        />
      </Toolbar>

      <Section
        title="카카오톡·문자로 받은 요청 등록"
        description="학부모가 보낸 글을 그대로 붙여 넣으면 AI 초안과 함께 아래 처리할 요청에 올라가요."
      >
        <PasteRequestForm students={students} parentsByStudent={parentsByStudent} />
      </Section>

      <Section
        variant="plain"
        title="처리할 학부모 요청"
        count={shownPendingCount}
        description="AI 초안을 고쳐 학생에게 보내요. 학생에게 시킬 일이 없으면 확인만 눌러요."
      >
        {inbox.pending.length === 0 ? (
          <div className="rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
            <EmptyState
              compact
              icon={Inbox}
              title="처리할 학부모 요청이 없어요"
              description="학부모가 앱에서 지도 요청을 남기거나 위에서 받은 글을 등록하면 AI 초안과 함께 여기에 모여요."
            />
          </div>
        ) : (
          <>
            {shownPendingCount === 0 && (
              <div className="rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
                <EmptyState compact icon={Search} title="검색 결과가 없어요" description="이름이나 내용을 다시 확인해 주세요." />
              </div>
            )}
            {/* 고치던 지시 문장이 검색으로 지워지지 않게 안 맞는 카드는 숨기기만 한다 */}
            <ul className="flex flex-col gap-x3">
              {inbox.pending.map((item) => (
                <PendingCard key={item.id} item={item} hidden={!pendingMatch(item)} aiEnabled={aiEnabled} />
              ))}
            </ul>
          </>
        )}
      </Section>

      <Section title="바로 지시하기" description="학부모 요청 없이 학생에게 바로 지시를 보내요.">
        <DirectInstructionForm students={students} />
      </Section>

      <Section title="보낸 지시" count={shownSent.length} description="최근 100건이에요. 학생이 확인하면 시각이 남아요.">
        {inbox.sent.length === 0 ? (
          <EmptyState compact icon={SendHorizontal} title="아직 보낸 지시가 없어요" />
        ) : shownSent.length === 0 ? (
          <EmptyState compact icon={Search} title="검색 결과가 없어요" />
        ) : (
          <ul className="divide-y divide-stroke-neutral-muted">
            {shownSent.map((item) => (
              <SentInstruction key={item.id} item={item} showStudent />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/**
 * 카카오톡·문자·전화로 받은 지도 요청 등록 — 글을 붙여 넣으면 이름이 나온 학생을 골라 두고,
 * 등록하면 AI 초안과 함께 처리할 요청에 올라간다 (보내기는 아래 카드에서).
 */
function PasteRequestForm({
  students,
  parentsByStudent,
}: {
  students: InstructionStudentOption[];
  parentsByStudent: ParentOptions;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [studentId, setStudentId] = useState("");
  // 직접 고른 뒤에는 글을 고쳐도 학생을 바꾸지 않는다
  const [picked, setPicked] = useState(false);
  const [channel, setChannel] = useState<RequestChannel>("KAKAO");
  // undefined = 아직 안 고름(연결된 학부모가 한 명이면 그 사람), null = 앱을 쓰지 않는 학부모
  const [requester, setRequester] = useState<string | null | undefined>(undefined);
  const [pending, startTransition] = useTransition();

  const parents = parentsByStudent[studentId] ?? [];
  const requesterId = requester === undefined ? (parents.length === 1 ? parents[0].id : null) : requester;
  const cleaned = cleanPastedMessage(text);

  function changeText(value: string) {
    setText(value);
    if (picked) return;
    const guess = guessStudentId(value, students) ?? "";
    if (guess !== studentId) {
      setStudentId(guess);
      setRequester(undefined);
    }
  }

  function pickStudent(id: string) {
    setStudentId(id);
    setPicked(true);
    setRequester(undefined);
  }

  function submit() {
    if (!studentId) return void toast.error("학생을 골라 주세요");
    startTransition(async () => {
      const created = await runAction(() =>
        createPastedRequestAction({ studentId, content: text, channel, requesterId: requesterId ?? undefined }),
      );
      if (!created) return;
      toast.success(
        created.draft
          ? "처리할 요청에 올렸어요. AI 초안을 확인하고 보내 주세요"
          : "처리할 요청에 올렸어요. AI 초안이 없어 지시를 직접 적어 주세요",
      );
      setText("");
      setStudentId("");
      setPicked(false);
      setRequester(undefined);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-x3">
      <Textarea
        value={text}
        onChange={(e) => changeText(e.target.value)}
        rows={3}
        maxLength={PASTED_REQUEST_MAX_LEN + 200}
        placeholder="학부모가 보낸 카카오톡·문자를 그대로 붙여 넣어 주세요"
        aria-label="학부모가 보낸 글"
        autoComplete="off"
        disabled={pending}
        className="resize-none"
      />

      {text.trim() !== "" && (
        <>
          <div className="flex flex-col gap-x2">
            <span className="t4-medium text-fg-neutral">학생</span>
            <Combobox
              items={students.map((s) => ({ value: s.id, label: s.name, subLabel: s.grade }))}
              value={studentId}
              onChange={pickStudent}
              placeholder="학생 선택"
              searchPlaceholder="이름 검색..."
              emptyMessage="학생을 찾을 수 없습니다"
              disabled={pending}
            />
            {studentId && !picked && (
              <p className="t3-regular text-fg-neutral-subtle">글에 나온 이름으로 골랐어요. 맞는지 확인해 주세요.</p>
            )}
          </div>

          <div className="flex flex-col gap-x2">
            <span className="t4-medium text-fg-neutral">받은 경로</span>
            <div className="flex flex-wrap gap-x1_5" role="group" aria-label="받은 경로">
              {(Object.keys(REQUEST_CHANNELS) as RequestChannel[]).map((key) => (
                <FilterChip key={key} selected={channel === key} onClick={() => setChannel(key)} disabled={pending}>
                  {REQUEST_CHANNELS[key]}
                </FilterChip>
              ))}
            </div>
          </div>

          {studentId && (
            <div className="flex flex-col gap-x2">
              <span className="t4-medium text-fg-neutral">요청한 학부모</span>
              {parents.length === 0 ? (
                <p className="t3-regular text-fg-neutral-subtle">
                  앱에 연결된 학부모가 없어요. 학생에게 보낸 뒤 답장을 복사해 직접 보내 주세요.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-x1_5" role="group" aria-label="요청한 학부모">
                    {parents.map((parent) => (
                      <FilterChip
                        key={parent.id}
                        selected={requesterId === parent.id}
                        onClick={() => setRequester(parent.id)}
                        disabled={pending}
                      >
                        {parent.label}
                      </FilterChip>
                    ))}
                    <FilterChip selected={requesterId === null} onClick={() => setRequester(null)} disabled={pending}>
                      앱을 쓰지 않는 학부모
                    </FilterChip>
                  </div>
                  <p className="t3-regular text-fg-neutral-subtle">
                    {requesterId
                      ? "고른 학부모의 앱에 이 글과 전달 결과가 그대로 보여요. 학부모가 보낸 글만 넣어 주세요."
                      : "앱 알림이 가지 않아요. 학생에게 보낸 뒤 답장을 복사해 직접 보내 주세요."}
                  </p>
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-x2">
            <span className="mr-auto t3-regular tabular-nums text-fg-neutral-subtle">
              {cleaned.length}/{PASTED_REQUEST_MAX_LEN}
            </span>
            <Button
              type="button"
              size="sm"
              onClick={submit}
              disabled={pending || !studentId || cleaned.length < 5 || cleaned.length > PASTED_REQUEST_MAX_LEN}
            >
              <ClipboardPaste aria-hidden />
              {pending ? "AI 초안 만드는 중…" : "요청 등록"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function PendingCard({ item, hidden, aiEnabled }: { item: PendingRequest; hidden?: boolean; aiEnabled: boolean }) {
  const router = useRouter();
  const [content, setContent] = useState(item.draft?.content ?? "");
  // 다시 만들기·버리기 뒤 새로고침 전에 보내도 지운 초안 id 가 넘어가지 않게 따로 든다
  const [draftId, setDraftId] = useState<string | undefined>(item.draft?.id);
  const [pending, startTransition] = useTransition();
  // 학부모 답장 — AI 안내가 먼저 답했으면 그 글에서 고쳐 쓴다
  const [replyOpen, setReplyOpen] = useState(false);
  const [reply, setReply] = useState(item.reply?.content ?? "");
  const [replying, startReply] = useTransition();
  const busy = pending || replying;

  function send() {
    startTransition(async () => {
      const sent = await runAction(() =>
        sendInstructionAction({ studentId: item.student.id, content, requestId: item.id, draftId }),
      );
      if (!sent) return;
      const replyText = sent.replyText;
      if (replyText && !item.parentInApp) {
        // 앱을 쓰지 않는 학부모 — 전달했다는 답장을 운영진이 직접 보낸다
        toast.success(`${item.student.name} 학생에게 보냈어요`, {
          description: "앱을 쓰지 않는 학부모예요. 답장을 보낸 뒤 보낸 지시에서 보냈어요로 기록해 주세요.",
          action: { label: "답장 복사", onClick: () => void copyParentReply(replyText) },
          duration: 15000,
        });
      } else {
        toast.success(`${item.student.name} 학생에게 보냈어요`);
      }
      router.refresh();
    });
  }

  function regenerate() {
    startTransition(async () => {
      const draft = await runAction(() => regenerateInstructionDraftAction(item.id));
      if (!draft) return;
      setContent(draft.content);
      setDraftId(draft.id);
      toast.success("AI 초안을 새로 만들었어요");
    });
  }

  function discard() {
    if (!draftId) return;
    startTransition(async () => {
      // 성공이면 undefined(data 없음), 실패면 null
      if ((await runAction(() => discardInstructionDraftAction(draftId))) === null) return;
      setContent("");
      setDraftId(undefined);
      toast.success("초안을 버렸어요");
    });
  }

  function draftReply() {
    startReply(async () => {
      const draft = await runAction(() => draftParentInquiryReplyAction(item.id));
      if (draft) setReply(draft);
    });
  }

  function sendReply() {
    startReply(async () => {
      // 성공이면 undefined(data 없음), 실패면 null
      if ((await runAction(() => replyParentInquiryAction({ requestId: item.id, content: reply }))) === null) return;
      toast.success("답장을 보냈어요");
      setReplyOpen(false);
      router.refresh();
    });
  }

  function checkOnly() {
    startTransition(async () => {
      try {
        await checkCommunication(item.id, item.student.id);
        toast.success("확인 처리했어요");
        router.refresh();
      } catch {
        toast.error("처리하지 못했어요. 잠시 뒤 다시 시도해 주세요");
      }
    });
  }

  return (
    <li hidden={hidden} className="rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default">
      <div className="px-x5 pt-x5">
        <div className="flex flex-wrap items-center gap-x1_5">
          <Link
            href={`/students/${item.student.id}`}
            className="t4-medium text-fg-neutral underline-offset-4 hover:underline"
          >
            {item.student.name}
          </Link>
          <span className="t3-regular text-fg-neutral-subtle">{item.student.grade}</span>
          <span className="t3-regular text-fg-neutral-subtle">
            · {item.channel ? "등록" : "요청"} {item.createdByName}
          </span>
          <ChannelBadge channel={item.channel} />
          {!item.parentInApp && <StatusBadge tone="gray">앱 알림 없음</StatusBadge>}
          <span className="ml-auto t3-regular tabular-nums text-fg-neutral-subtle">{fmt(item.createdAt)}</span>
        </div>

        <div className="mt-x3 rounded-r3 bg-bg-layer-fill px-x4 py-x3">
          <RequestText text={item.content} />
        </div>

        {item.reply && (
          <div className="mt-x2 rounded-r3 border border-stroke-neutral-muted px-x4 py-x3">
            <div className="flex flex-wrap items-baseline gap-x1_5">
              <span className="t3-medium text-fg-neutral-muted">
                {item.reply.byName === AI_SENDER_NAME ? "AI 안내가 답했어요" : `${item.reply.byName} 답장`}
              </span>
              {item.reply.at && (
                <span className="ml-auto t3-regular tabular-nums text-fg-neutral-subtle">{fmt(item.reply.at)}</span>
              )}
            </div>
            <p className="mt-x1 whitespace-pre-wrap break-words t4-regular text-fg-neutral">{item.reply.content}</p>
          </div>
        )}

        {item.canReply && (
          <div className="mt-x2 flex flex-col gap-x2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={() => setReplyOpen((v) => !v)}
              disabled={replying}
              aria-expanded={replyOpen}
            >
              <Reply aria-hidden />
              {item.reply ? "답장 고쳐 보내기" : "학부모에게 답장"}
            </Button>
            {replyOpen && (
              <div className="flex flex-col gap-x1_5">
                <Textarea
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
                  rows={3}
                  maxLength={INQUIRY_REPLY_MAX_LEN}
                  placeholder="학부모에게 보낼 답장을 적어 주세요"
                  aria-label="학부모에게 보낼 답장"
                  autoComplete="off"
                  enterKeyHint="enter"
                  autoFocus
                  disabled={busy}
                  // 휴대폰에선 16px (iOS 확대 방지)
                  className="resize-none t5-regular md:t4-regular"
                />
                <div className="flex items-start justify-between gap-x2 t3-regular text-fg-neutral-subtle">
                  <p>학부모 앱에 운영진 답장으로 보여요. 보내면 이 요청은 확인 처리돼요.</p>
                  <span className="shrink-0 tabular-nums">
                    {reply.length}/{INQUIRY_REPLY_MAX_LEN}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-x2">
                  {replying && <Loader2 className="size-4 animate-spin text-fg-neutral-subtle" aria-label="처리 중" />}
                  {aiEnabled && (
                    <Button type="button" variant="secondary" size="sm" onClick={draftReply} disabled={busy}>
                      AI 초안
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={sendReply}
                    // 이미 나간 답장과 같은 글은 다시 보내지 않는다 (학부모에게 알림이 또 간다) — 그대로 두려면 확인만
                    disabled={busy || !reply.trim() || reply.trim() === item.reply?.content}
                  >
                    <Send aria-hidden />
                    답장 보내기
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-x4 flex items-center gap-x1_5">
          <span className="t4-medium text-fg-neutral">학생에게 보낼 지시</span>
          {draftId && <StatusBadge tone="violet">AI 초안</StatusBadge>}
        </div>
        <div className="mt-x2">
          <InstructionField
            value={content}
            onChange={setContent}
            disabled={busy}
            placeholder={
              draftId ? undefined : "AI 초안이 없어요. 직접 적거나 AI 초안 다시 만들기를 눌러 주세요"
            }
          />
        </div>
      </div>

      <div className="mt-x4 flex flex-wrap items-center gap-x2 border-t border-stroke-neutral-muted px-x5 py-x3">
        <Button type="button" variant="ghost" size="sm" onClick={checkOnly} disabled={busy}>
          확인만
        </Button>
        {draftId && (
          <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={busy}>
            초안 버리기
          </Button>
        )}
        <div className="ml-auto flex items-center gap-x2">
          {pending && <Loader2 className="size-4 animate-spin text-fg-neutral-subtle" aria-label="처리 중" />}
          <Button type="button" variant="secondary" size="sm" onClick={regenerate} disabled={busy}>
            <RefreshCw aria-hidden />
            AI 초안 다시 만들기
          </Button>
          <Button type="button" size="sm" onClick={send} disabled={busy || !content.trim()}>
            <Send aria-hidden />
            학생에게 보내기
          </Button>
        </div>
      </div>
    </li>
  );
}
