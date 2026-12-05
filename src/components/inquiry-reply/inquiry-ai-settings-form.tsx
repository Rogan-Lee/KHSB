"use client";

// 문의 자동 답변 설정 (원장급) — AI 답변 쓰기 · 단순 질문 바로 답장 · 시설 안내.
// 규칙·판정은 src/lib/inquiry-reply.ts, 저장은 saveInquiryAiSettings.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Switch } from "seed-design/ui/switch";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FormActions, FormField, Section } from "@/components/backoffice/ui";
import { saveInquiryAiSettings } from "@/actions/inquiry-reply";
import { INQUIRY_GUIDE_MAX_LEN, type InquiryAiSettings } from "@/lib/inquiry-reply";

const GUIDE_PLACEHOLDER = `운영 시간: 평일 08:00~24:00, 주말 09:00~22:00
위치·주차: …
준비물: …
휴대폰·외출 규정: …
자주 묻는 질문
- 도시락은 어떻게 신청하나요? → …`;

// 서버가 저장하는 모양과 같게 — 자동 답장은 AI 답변이 켜져 있을 때만, 시설 안내는 앞뒤 공백 없이
const normalize = (s: InquiryAiSettings): InquiryAiSettings => ({
  enabled: s.enabled,
  autoReply: s.enabled && s.autoReply,
  guide: s.guide.trim(),
});

export function InquiryAiSettingsForm({ initial }: { initial: InquiryAiSettings }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(() => normalize(initial));
  const [enabled, setEnabled] = useState(saved.enabled);
  const [autoReply, setAutoReply] = useState(saved.autoReply);
  const [guide, setGuide] = useState(initial.guide);

  const next = normalize({ enabled, autoReply, guide });
  const dirty = next.enabled !== saved.enabled || next.autoReply !== saved.autoReply || next.guide !== saved.guide;

  function save() {
    startTransition(async () => {
      // 요청이 실패해도 오류 화면으로 넘어가 적어 둔 시설 안내를 잃지 않게 잡는다
      const result = await saveInquiryAiSettings(next).catch(() => ({ ok: false as const, error: "저장하지 못했습니다" }));
      if (result.ok) {
        setSaved(next);
        toast.success("저장했어요");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Section className="max-w-3xl">
      <div className="flex flex-col gap-x5">
        <div className="flex flex-col gap-x3 rounded-r3 bg-bg-layer-fill px-x4 py-x4">
          {/* 세로 배치 안에 그대로 두면 스위치가 가로로 늘어나 라벨이 오른쪽 끝으로 밀린다 */}
          <div className="flex">
            <Switch
              size="24"
              label="AI 답변 쓰기"
              checked={enabled}
              disabled={pending}
              onCheckedChange={(v) => {
                setEnabled(v);
                // 껐다 켰을 때 자동 답장이 저절로 다시 켜지지 않게 함께 끈다
                if (!v) setAutoReply(false);
              }}
              inputProps={{ "aria-describedby": "inquiry-ai-enabled-desc" }}
            />
          </div>
          <p id="inquiry-ai-enabled-desc" className="t3-regular text-fg-neutral-subtle">
            가족 톡방·학부모 문의·입회 문의에 답변 초안을 써요. 켜면 문의 글이 이름과 연락처를 가린 채 AI(Groq)로
            전송돼요.
          </p>
        </div>

        <div className="flex flex-col gap-x3 rounded-r3 bg-bg-layer-fill px-x4 py-x4">
          <div className="flex">
            <Switch
              size="24"
              label="단순 질문에 바로 답장"
              checked={autoReply}
              disabled={pending || !enabled}
              onCheckedChange={setAutoReply}
              inputProps={{ "aria-describedby": "inquiry-ai-auto-desc" }}
            />
          </div>
          <p id="inquiry-ai-auto-desc" className="t3-regular text-fg-neutral-subtle">
            시설 안내에 답이 그대로 있는 질문은 AI가 바로 답해요. 가족 톡방과 학부모 문의에만 적용되고 &lsquo;AI
            안내&rsquo; 이름으로 나가요. 운영진 미확인 표시는 그대로 남아서 답을 확인할 수 있어요.
          </p>
        </div>

        <FormField
          label="시설 안내"
          htmlFor="inquiry-ai-guide"
          hint={
            <span className="flex items-start justify-between gap-x3">
              <span>
                여기 적힌 내용만 근거로 답해요. 적혀 있지 않은 내용은 &lsquo;확인 후 안내드리겠습니다&rsquo;로 써요.
              </span>
              <span className="shrink-0 tabular-nums">
                {guide.length.toLocaleString()}/{INQUIRY_GUIDE_MAX_LEN.toLocaleString()}
              </span>
            </span>
          }
        >
          <Textarea
            id="inquiry-ai-guide"
            value={guide}
            maxLength={INQUIRY_GUIDE_MAX_LEN}
            rows={16}
            disabled={pending}
            enterKeyHint="enter"
            autoComplete="off"
            placeholder={GUIDE_PLACEHOLDER}
            onChange={(e) => setGuide(e.target.value)}
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
            // 모바일은 16px (iOS 확대 방지)
            className="resize-y t5-regular md:t4-regular"
          />
        </FormField>

        <FormActions>
          <Button onClick={save} disabled={pending || !dirty} className="w-full sm:w-auto">
            {pending ? "저장 중…" : "저장"}
          </Button>
        </FormActions>
      </div>
    </Section>
  );
}
