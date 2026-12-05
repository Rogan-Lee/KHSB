"use client";

// 문의 자동 답변 설정 (원장급) — AI 답변 쓰기 · 먼저 응대 · 답하는 이름. 지식 문서는 knowledge-docs.tsx.
// 규칙·판정은 src/lib/inquiry-reply.ts, 저장은 saveInquiryAiSettings.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Switch } from "seed-design/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormActions, FormField, Section } from "@/components/backoffice/ui";
import { saveInquiryAiSettings } from "@/actions/inquiry-reply";
import { MascotAvatar } from "@/components/inquiry-reply/mascot-avatar";
import {
  AI_NAME_MAX_LEN,
  aiName,
  DEFAULT_AI_NAME,
  HANDOFF_TEXT,
  type InquiryAiSettings,
} from "@/lib/inquiry-reply";

type Form = Pick<InquiryAiSettings, "enabled" | "autoReply" | "name">;

// 서버가 저장하는 모양과 같게 — 먼저 응대는 AI 답변이 켜져 있을 때만, 이름이 비면 기본 이름
const normalize = (s: Form): Form => ({
  enabled: s.enabled,
  autoReply: s.enabled && s.autoReply,
  name: aiName(s.name),
});

export function InquiryAiSettingsForm({ initial }: { initial: InquiryAiSettings }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(() => normalize(initial));
  const [enabled, setEnabled] = useState(saved.enabled);
  const [autoReply, setAutoReply] = useState(saved.autoReply);
  const [name, setName] = useState(saved.name);

  const next = normalize({ enabled, autoReply, name });
  const dirty = next.enabled !== saved.enabled || next.autoReply !== saved.autoReply || next.name !== saved.name;

  function save() {
    startTransition(async () => {
      // 요청이 실패해도 오류 화면으로 넘어가지 않게 잡는다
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
    <Section>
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
              label="먼저 응대하기"
              checked={autoReply}
              disabled={pending || !enabled}
              onCheckedChange={setAutoReply}
              inputProps={{ "aria-describedby": "inquiry-ai-auto-desc" }}
            />
          </div>
          <p id="inquiry-ai-auto-desc" className="t3-regular text-fg-neutral-subtle">
            가족 톡방에 문의가 오면 아래 이름으로 먼저 답해요. 문서에 답이 그대로 있으면 바로 답하고, 없으면 &lsquo;
            {HANDOFF_TEXT}&rsquo;라고 알린 뒤 운영진에게 넘겨요. 운영진이 대화 중일 때는 끼어들지 않고, 운영진 미확인
            표시는 그대로 남아요. 학부모 앱 문의에는 답이 있을 때만 답해요.
          </p>
          <FormField
            label="답하는 이름"
            htmlFor="inquiry-ai-name"
            hint="톡방 말풍선과 학부모 앱 답장에 이 이름과 얼굴이 보여요. AI가 답한다는 걸 알 수 있게 이름에 AI를 넣는 걸 권해요."
          >
            <div className="flex items-center gap-x3">
              <MascotAvatar className="size-x10" />
              <Input
                id="inquiry-ai-name"
                value={name}
                maxLength={AI_NAME_MAX_LEN}
                disabled={pending || !enabled}
                placeholder={DEFAULT_AI_NAME}
                enterKeyHint="done"
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
                // 모바일은 16px (iOS 확대 방지)
                className="max-w-xs t5-regular md:t4-regular"
              />
            </div>
          </FormField>
        </div>

        <FormActions>
          <Button onClick={save} disabled={pending || !dirty} className="w-full sm:w-auto">
            {pending ? "저장 중…" : "저장"}
          </Button>
        </FormActions>
      </div>
    </Section>
  );
}
