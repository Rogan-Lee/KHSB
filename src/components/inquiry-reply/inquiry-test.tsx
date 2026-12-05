"use client";

// 문의 자동 답변 시험 (원장급) — 지금 문서로 어떻게 응대할지 미리 본다.
// 보내거나 저장하지 않는다 (testInquiryAnswer).

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Section, StatusBadge } from "@/components/backoffice/ui";
import { testInquiryAnswer, type InquiryTestResult } from "@/actions/inquiry-reply";
import { HANDOFF_TEXT } from "@/lib/inquiry-reply";

const STATUS = {
  answer: { tone: "ok", label: "바로 답해요" },
  handoff: { tone: "info", label: "운영진에게 넘겨요" },
  none: { tone: "gray", label: "답하지 않아요" },
} as const;

const TEXT = "whitespace-pre-wrap break-words t4-regular text-fg-neutral";
const NOTE = "break-words t3-regular text-fg-neutral-subtle";

export function InquiryTest() {
  const [pending, startTransition] = useTransition();
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<InquiryTestResult | null>(null);

  function run() {
    // 앞선 결과가 새 문의의 답처럼 보이지 않게 먼저 지운다 (transition 안에서 지우면 끝날 때까지 남는다)
    setResult(null);
    startTransition(async () => {
      const res = await testInquiryAnswer(question).catch(() => ({ ok: false as const, error: "시험하지 못했습니다" }));
      if (res.ok) setResult(res.data);
      else toast.error(res.error);
    });
  }

  return (
    <Section
      title="시험해 보기"
      description="학부모가 톡방에 쓴 글이라고 보고, 먼저 응대하기를 켰을 때 어떻게 응대할지 미리 봐요. 실제로 보내거나 저장하지 않아요."
    >
      <form
        className="flex gap-x2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!pending && question.trim()) run();
        }}
      >
        <Input
          id="inquiry-test-question"
          aria-label="시험할 문의"
          value={question}
          maxLength={300}
          placeholder="예: 주말에는 몇 시까지 하나요?"
          enterKeyHint="send"
          autoComplete="off"
          onChange={(e) => setQuestion(e.target.value)}
          onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
          // 모바일은 16px (iOS 확대 방지)
          className="min-w-0 flex-1 t5-regular md:t4-regular"
        />
        <Button type="submit" disabled={pending || !question.trim()}>
          {pending ? "시험 중…" : "시험"}
        </Button>
      </form>

      <div aria-live="polite">
        {result && (
          <div className="mt-x4 flex flex-col gap-x2 rounded-r3 bg-bg-layer-fill px-x4 py-x4">
            <StatusBadge tone={STATUS[result.kind].tone} className="self-start">
              {STATUS[result.kind].label}
            </StatusBadge>
            {result.kind === "answer" && (
              <>
                <p className={TEXT}>{result.reply}</p>
                {result.sources.length > 0 && <p className={NOTE}>근거 문서: {result.sources.join(", ")}</p>}
              </>
            )}
            {result.kind === "handoff" && (
              <>
                <p className={TEXT}>가족에게는 &lsquo;{HANDOFF_TEXT}&rsquo;라고 보여요.</p>
                {result.reply && (
                  <div>
                    <p className="t3-medium text-fg-neutral-subtle">운영진용 초안</p>
                    <p className={`mt-x1 ${TEXT}`}>{result.reply}</p>
                  </div>
                )}
                <p className={NOTE}>
                  {result.searched.length > 0
                    ? `찾아본 문서: ${result.searched.join(", ")}`
                    : "관련 문서를 찾지 못했어요"}
                </p>
              </>
            )}
            {result.kind === "none" && (
              <p className={TEXT}>인사나 가족끼리 나눈 말처럼 답이 필요 없는 글로 봤어요.</p>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}
