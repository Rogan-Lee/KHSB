// 문의 답변 AI 호출 — 서버 전용. 규칙·판정은 inquiry-reply.ts (순수 함수).
// "use server" 파일이 아니므로 여기 export 는 공개 엔드포인트가 아니다. 호출 측이 권한을 확인한다.

import { groqChat } from "@/lib/groq";
import {
  INQUIRY_AI_KEY,
  inquirySystemPrompt,
  parseInquiryAiSettings,
  parseInquiryDraft,
  type InquiryAiSettings,
  type InquiryChannel,
  type InquiryDraft,
} from "@/lib/inquiry-reply";
import type { MaskTarget } from "@/lib/privacy/pseudonym";
import { prisma } from "@/lib/prisma";

const FEATURE: Record<InquiryChannel, string> = {
  FAMILY_CHAT: "문의 답변 (가족 톡방)",
  PARENT_INQUIRY: "문의 답변 (학부모 문의)",
  WAITLIST: "문의 답변 (입회 문의)",
};

export async function getInquiryAiSettings(): Promise<InquiryAiSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: INQUIRY_AI_KEY }, select: { value: true } });
  return parseInquiryAiSettings(row?.value);
}

/**
 * 문의 하나에 답변을 쓴다. 꺼져 있거나 AI 가 실패하면 null (호출 측은 "직접 적어 주세요"로 안내).
 * auto 는 자동 답장을 켰고 시설 안내에 근거가 있을 때만 true — 이때만 확인 없이 보내도 된다.
 */
export async function draftInquiryReply(input: {
  channel: InquiryChannel;
  question: string;
  /** 앞선 대화 (가족 톡방) */
  history?: string;
  /** 글에 나올 수 있는 당사자 이름 — 가명으로 바꿔 보낸다 */
  targets?: MaskTarget[];
  studentId?: string | null;
  /** 초안을 누른 직원. 자동 실행이면 비운다 */
  actorId?: string | null;
  settings?: InquiryAiSettings;
}): Promise<InquiryDraft | null> {
  const settings = input.settings ?? (await getInquiryAiSettings());
  const question = input.question.trim();
  if (!settings.enabled || !question || !process.env.GROQ_API_KEY) return null;
  try {
    const raw = await groqChat({
      feature: FEATURE[input.channel],
      targets: input.targets,
      studentId: input.studentId,
      actorId: input.actorId,
      messages: [
        { role: "system", content: inquirySystemPrompt(input.channel, settings.guide) },
        {
          role: "user",
          content: `${input.history ? `[앞선 대화]\n${input.history}\n\n` : ""}[문의]\n${question}`,
        },
      ],
      options: { temperature: 0.2, response_format: { type: "json_object" } },
    });
    const draft = parseInquiryDraft(raw, question, settings.guide);
    return draft && { reply: draft.reply, auto: draft.auto && settings.autoReply };
  } catch (error) {
    console.error("[inquiry reply]", error);
    return null;
  }
}
