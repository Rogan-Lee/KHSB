"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardPaste } from "lucide-react";
import { createPastedRequestAction } from "@/actions/student-instructions";
import {
  cleanPastedMessage,
  guessStudentId,
  PASTED_REQUEST_MAX_LEN,
  REQUEST_CHANNELS,
  type RequestChannel,
} from "@/lib/guidance-request";
import { FilterChip } from "@/components/backoffice/ui";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { runAction, type InstructionStudentOption } from "./instruction-panel";

/** 학생별 앱에 연결된 학부모 (AuthUser.id · 표시 이름) — getParentOptionsByStudent */
export type ParentOptions = Record<string, { id: string; label: string }[]>;

type Props = { students: InstructionStudentOption[]; parentsByStudent: ParentOptions };

/** 카카오톡·문자·전화로 받은 요청을 붙여 넣어 등록 — 페이지 머리 버튼 + 대화 상자 */
export function PasteRequestDialog(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary">
          <ClipboardPaste aria-hidden />
          붙여 넣어 등록
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>카카오톡·문자로 받은 요청 등록</DialogTitle>
          <DialogDescription>
            학부모가 보낸 글을 그대로 붙여 넣으면 AI 초안과 함께 처리 전 목록에 올라가요.
          </DialogDescription>
        </DialogHeader>
        <PasteRequestForm {...props} onCreated={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * 글을 붙여 넣으면 이름이 나온 학생을 골라 두고, 등록하면 AI 초안과 함께 처리 전 목록에 올라간다.
 * 등록한 요청을 바로 열어 준다 — 학생에게 전달은 대화 아래 입력 카드에서.
 */
function PasteRequestForm({ students, parentsByStudent, onCreated }: Props & { onCreated: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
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
  const tooLong = cleaned.length > PASTED_REQUEST_MAX_LEN;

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
          ? "요청을 등록했어요. AI 초안을 확인하고 학생에게 전달해 주세요"
          : "요청을 등록했어요. AI 초안이 없어 전달할 내용을 직접 적어 주세요",
      );
      onCreated();
      // 등록한 요청을 연다 — 요청함(request-inbox)이 주소의 ?id= 를 읽는다.
      // 요청함의 select 와 같이 목록 → 요청은 기록에 남기고, 요청 → 요청은 바꿔치기만 한다 (휴대폰 뒤로 가기 = 목록)
      const url = `${pathname}?id=${created.id}`;
      if (new URLSearchParams(window.location.search).has("id")) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-x3">
      <Textarea
        value={text}
        onChange={(e) => changeText(e.target.value)}
        onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
        rows={4}
        // 카카오톡에서 복사하면 줄마다 붙는 "[이름] [오후 3:02]" 는 떼고 세므로 조금 더 받는다
        maxLength={PASTED_REQUEST_MAX_LEN + 200}
        placeholder="학부모가 보낸 카카오톡·문자를 그대로 붙여 넣어 주세요"
        aria-label="학부모가 보낸 글"
        autoComplete="off"
        enterKeyHint="enter"
        disabled={pending}
        // 휴대폰에선 16px (iOS 확대 방지)
        className="max-h-[40dvh] resize-none t5-regular md:t4-regular"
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
                  앱에 연결된 학부모가 없어요. 학생에게 전달한 뒤 답장을 복사해 직접 보내 주세요.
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
                      : "앱 알림이 가지 않아요. 학생에게 전달한 뒤 답장을 복사해 직접 보내 주세요."}
                  </p>
                </>
              )}
            </div>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center justify-end gap-x2">
        <span
          className={cn("mr-auto t3-regular tabular-nums", tooLong ? "t3-medium text-fg-critical" : "text-fg-neutral-subtle")}
          role={tooLong ? "alert" : undefined}
        >
          {cleaned.length}/{PASTED_REQUEST_MAX_LEN}
        </span>
        <Button type="button" size="sm" onClick={submit} disabled={pending || !studentId || cleaned.length < 5 || tooLong}>
          <ClipboardPaste aria-hidden />
          {pending ? "AI 초안 만드는 중…" : "요청 등록"}
        </Button>
      </div>
    </div>
  );
}
