"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { INQUIRY_AI_KEY, INQUIRY_GUIDE_MAX_LEN, type InquiryAiSettings } from "@/lib/inquiry-reply";
import { prisma } from "@/lib/prisma";
import { isFullAccess } from "@/lib/roles";

// 문의 자동 답변 설정(소통 › 문의 자동 답변) — 원장급만 바꾼다. 로직은 src/lib/inquiry-reply.ts.

type Result = { ok: true } | { ok: false; error: string };

export async function saveInquiryAiSettings(input: InquiryAiSettings): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id || !isFullAccess(session.user.role)) return { ok: false, error: "권한이 없습니다" };

  const guide = String(input.guide ?? "").trim();
  if (guide.length > INQUIRY_GUIDE_MAX_LEN) {
    return { ok: false, error: `시설 안내는 ${INQUIRY_GUIDE_MAX_LEN.toLocaleString()}자까지 쓸 수 있어요` };
  }
  const enabled = input.enabled === true;
  // 자동 답장은 AI 답변을 켰을 때만 뜻이 있다
  const settings: InquiryAiSettings = { enabled, autoReply: enabled && input.autoReply === true, guide };
  const value = JSON.stringify(settings);
  await prisma.appSetting.upsert({
    where: { key: INQUIRY_AI_KEY },
    update: { value },
    create: { key: INQUIRY_AI_KEY, value },
  });
  revalidatePath("/inquiry-reply");
  return { ok: true };
}
