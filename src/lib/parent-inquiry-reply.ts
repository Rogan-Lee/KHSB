// 학부모 문의(Communication, PARENT_REQUEST) 답장 — 학부모가 앱 "원장님께 문의"로 보낸 글에만 답한다.
// 운영진이 전화 등을 받고 대신 적은 요청은 내부 기록이라 답장이 갈 곳이 없다.
// "use server" 파일이 아니므로 여기 export 는 공개 엔드포인트가 아니다. 호출 측이 권한을 확인한다.

import { z } from "zod";

import { isGuidanceRequest } from "@/lib/guidance-request";
import { aiReplier, INQUIRY_REPLY_MAX_LEN, parseReplier } from "@/lib/inquiry-reply";
import { draftInquiryReply, getInquiryAiSettings } from "@/lib/inquiry-reply-ai";
import { MobileApiError } from "@/lib/mobile-auth";
import { sendMobilePush } from "@/lib/mobile-push";
import { prisma } from "@/lib/prisma";

const replySchema = z.object({
  requestId: z.string().min(1),
  content: z
    .string()
    .trim()
    .min(1, "답장 내용을 적어 주세요")
    .max(INQUIRY_REPLY_MAX_LEN, `답장은 ${INQUIRY_REPLY_MAX_LEN}자까지 쓸 수 있어요`),
});

/** 학부모 앱에 보이는 답한 사람 — 캐릭터면 그 이름, 사람이면 "운영진" (직원 이름은 내보내지 않는다) */
export function replierLabel(repliedByName: string | null) {
  const by = parseReplier(repliedByName);
  return by.ai ? by.name : "운영진";
}

/** 이 사람들이 쓴 요청 중 학부모 앱에서 온 것 — "작성자:학생" 키 */
export async function parentWrittenKeys(rows: { createdById: string; studentId: string }[]) {
  if (rows.length === 0) return new Set<string>();
  const links = await prisma.parentLink.findMany({
    where: { authUserId: { in: [...new Set(rows.map((r) => r.createdById))] } },
    select: { authUserId: true, studentId: true },
  });
  return new Set(links.map((l) => `${l.authUserId}:${l.studentId}`));
}

async function loadInquiry(requestId: string) {
  const request = await prisma.communication.findFirst({
    where: { id: requestId, type: "PARENT_REQUEST" },
    select: {
      id: true,
      content: true,
      reply: true,
      createdById: true,
      studentId: true,
      student: { select: { name: true } },
    },
  });
  if (!request) throw new MobileApiError("학부모 문의를 찾을 수 없습니다", 404);
  const fromParent = (await parentWrittenKeys([request])).has(`${request.createdById}:${request.studentId}`);
  return { ...request, fromParent };
}

async function pushReply(
  request: { createdById: string; studentId: string; content: string; student: { name: string } },
  reply: string,
) {
  // 지도 요청은 앱에서 문의와 떨어진 화면이다 — 새 앱은 kind 가 guidance 면 그 화면을 연다 (예전 앱은 url 대로 문의 목록)
  const guidance = isGuidanceRequest(request.content);
  await sendMobilePush({
    authUserIds: [request.createdById],
    title: `${request.student.name} ${guidance ? "지도 요청" : "문의"}에 답장이 왔어요`,
    // 답장 화면이 없는 예전 앱에서도 읽히게 본문에 답장을 넣는다
    body: reply.slice(0, 150),
    category: "SYSTEM",
    data: { kind: guidance ? "guidance" : "inquiry-reply", studentId: request.studentId, url: "/(parent)/inquiries" },
  }).catch((error) => console.error("[inquiry reply:push]", error));
}

/** 운영진 답장 — 저장하고 확인 처리한 뒤 학부모에게 알린다. 다시 보내면 답장을 바꾼다 */
export async function replyToParentInquiry(staff: { id: string; name?: string | null }, input: unknown) {
  const parsed = replySchema.safeParse(input);
  if (!parsed.success) throw new MobileApiError(parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요", 400);
  const request = await loadInquiry(parsed.data.requestId);
  if (!request.fromParent) throw new MobileApiError("학부모가 앱으로 보낸 문의에만 답장할 수 있어요", 422);
  const now = new Date();
  await prisma.communication.update({
    where: { id: request.id },
    data: {
      reply: parsed.data.content,
      repliedAt: now,
      repliedByName: staff.name?.trim() || "운영진",
      isChecked: true,
      checkedAt: now,
    },
    select: { id: true },
  });
  await pushReply(request, parsed.data.content);
  return { studentId: request.studentId };
}

/** 운영진이 누른 답장 초안과 근거 문서 — AI 가 꺼져 있거나 못 쓰면 null */
export async function draftParentInquiryReply(requestId: string, actorId: string) {
  const request = await loadInquiry(requestId);
  const draft = await draftInquiryReply({
    channel: "PARENT_INQUIRY",
    question: request.content,
    targets: [{ name: request.student.name }],
    studentId: request.studentId,
    actorId,
  });
  return draft?.reply ? { reply: draft.reply, sources: draft.sources, searched: draft.searched } : null;
}

/**
 * 새 학부모 문의 뒤처리 — 시설 안내에 답이 있는 단순 질문이면 캐릭터가 바로 답한다 (먼저 응대를 켰을 때만).
 * 답이 없는 문의는 그대로 운영진 받은함에 남는다 (답장 칸은 답 하나라 "전달했어요"를 넣지 않는다).
 * 확인 처리는 하지 않는다 — 캐릭터의 답도 받은함에 남아 사람이 한 번 본다. 답했으면 true.
 */
export async function autoReplyParentInquiry(requestId: string) {
  try {
    const [request, settings] = await Promise.all([loadInquiry(requestId), getInquiryAiSettings()]);
    if (!request.fromParent || request.reply) return false;
    const draft = await draftInquiryReply({
      channel: "PARENT_INQUIRY",
      question: request.content,
      targets: [{ name: request.student.name }],
      studentId: request.studentId,
      settings,
    });
    if (!draft?.auto) return false;
    // AI 가 쓰는 동안 운영진이 먼저 답했으면 덮어쓰지 않는다
    const saved = await prisma.communication.updateMany({
      where: { id: request.id, reply: null },
      data: { reply: draft.reply, repliedAt: new Date(), repliedByName: aiReplier(settings.name) },
    });
    if (saved.count === 0) return false;
    await pushReply(request, draft.reply);
    return true;
  } catch (error) {
    console.error("[inquiry reply:auto]", error);
    return false;
  }
}
