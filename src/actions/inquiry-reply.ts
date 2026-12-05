"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import {
  KNOWLEDGE_BODY_MAX_LEN,
  KNOWLEDGE_DOC_PREFIX,
  KNOWLEDGE_MAX_DOCS,
  KNOWLEDGE_TITLE_MAX_LEN,
  LEGACY_DOC_ID,
} from "@/lib/inquiry-knowledge";
import { aiName, INQUIRY_AI_KEY, type InquiryAiSettings } from "@/lib/inquiry-reply";
import { askInquiryAi, embedKnowledgeDoc, getInquiryAiSettings } from "@/lib/inquiry-reply-ai";
import { prisma } from "@/lib/prisma";
import { isFullAccess } from "@/lib/roles";

// 문의 자동 답변 설정·지식 문서(소통 › 문의 자동 답변) — 원장급만 바꾼다.
// 로직은 src/lib/inquiry-reply.ts · inquiry-knowledge.ts.

type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const DOC_ID = /^[0-9a-f-]{36}$/;
const TEST_MAX_LEN = 300;

async function requireDirector() {
  const session = await auth();
  return session?.user?.id && isFullAccess(session.user.role) ? session.user : null;
}

const settingsWrite = (settings: InquiryAiSettings) => {
  const value = JSON.stringify(settings);
  return prisma.appSetting.upsert({
    where: { key: INQUIRY_AI_KEY },
    update: { value },
    create: { key: INQUIRY_AI_KEY, value },
  });
};

export async function saveInquiryAiSettings(input: {
  enabled: boolean;
  autoReply: boolean;
  name: string;
}): Promise<Result> {
  if (!(await requireDirector())) return fail("권한이 없습니다");
  const current = await getInquiryAiSettings();
  const enabled = input.enabled === true;
  // 먼저 응대는 AI 답변을 켰을 때만 뜻이 있다. 이름을 비우면 기본 이름
  await settingsWrite({ ...current, enabled, autoReply: enabled && input.autoReply === true, name: aiName(input.name) });
  revalidatePath("/inquiry-reply");
  return { ok: true, data: undefined };
}

/** 지식 문서 저장 — id 가 없으면 새 문서. 예전 "시설 안내"(legacy)를 고치면 문서로 옮기고 옛 칸을 비운다 */
export async function saveKnowledgeDoc(input: { id?: string; title: string; body: string }): Promise<Result<{ id: string }>> {
  if (!(await requireDirector())) return fail("권한이 없습니다");
  const title = String(input.title ?? "").trim();
  const body = String(input.body ?? "").trim();
  if (!title) return fail("문서 제목을 적어 주세요");
  if (title.length > KNOWLEDGE_TITLE_MAX_LEN) return fail(`제목은 ${KNOWLEDGE_TITLE_MAX_LEN}자까지 쓸 수 있어요`);
  if (!body) return fail("문서 내용을 적어 주세요");
  if (body.length > KNOWLEDGE_BODY_MAX_LEN) {
    return fail(`문서 하나는 ${KNOWLEDGE_BODY_MAX_LEN.toLocaleString()}자까지 쓸 수 있어요. 나눠서 적어 주세요`);
  }
  // 뜻으로 찾는 검색용 벡터를 함께 저장한다. 못 만들면(키 없음·실패) 낱말 검색으로만 찾는다
  const emb = await embedKnowledgeDoc(title, body);
  const value = JSON.stringify({ title, body, ...(emb ? { emb } : {}) });

  if (input.id && input.id !== LEGACY_DOC_ID) {
    if (!DOC_ID.test(input.id)) return fail("문서를 찾을 수 없습니다");
    const saved = await prisma.appSetting.updateMany({ where: { key: KNOWLEDGE_DOC_PREFIX + input.id }, data: { value } });
    if (saved.count === 0) return fail("문서를 찾을 수 없습니다");
    revalidatePath("/inquiry-reply");
    return { ok: true, data: { id: input.id } };
  }

  const count = await prisma.appSetting.count({ where: { key: { startsWith: KNOWLEDGE_DOC_PREFIX } } });
  if (count >= KNOWLEDGE_MAX_DOCS) return fail(`문서는 ${KNOWLEDGE_MAX_DOCS}개까지 둘 수 있어요`);
  const id = randomUUID();
  const create = prisma.appSetting.create({ data: { key: KNOWLEDGE_DOC_PREFIX + id, value } });
  if (input.id === LEGACY_DOC_ID) {
    await prisma.$transaction([create, settingsWrite({ ...(await getInquiryAiSettings()), guide: "" })]);
  } else {
    await create;
  }
  revalidatePath("/inquiry-reply");
  return { ok: true, data: { id } };
}

export async function deleteKnowledgeDoc(id: string): Promise<Result> {
  if (!(await requireDirector())) return fail("권한이 없습니다");
  if (id === LEGACY_DOC_ID) {
    await settingsWrite({ ...(await getInquiryAiSettings()), guide: "" });
  } else {
    if (!DOC_ID.test(id)) return fail("문서를 찾을 수 없습니다");
    await prisma.appSetting.deleteMany({ where: { key: KNOWLEDGE_DOC_PREFIX + id } });
  }
  revalidatePath("/inquiry-reply");
  return { ok: true, data: undefined };
}

export type InquiryTestResult = {
  /** answer = 바로 답함 · handoff = 운영진에게 넘김 · none = 답할 필요 없는 글로 봄 */
  kind: "answer" | "handoff" | "none";
  /** answer 면 나갈 답, handoff 면 운영진용 초안 */
  reply: string;
  /** 답의 근거가 된 문서 */
  sources: string[];
  /** 문의와 관련 있다고 찾아본 문서 */
  searched: string[];
};

/**
 * 시험 문의 — 지금 문서로 어떻게 응대할지 미리 본다. 아무것도 보내거나 저장하지 않는다.
 * 원장님이 직접 적은 글이라 "AI 답변 쓰기"가 꺼져 있어도 시험할 수 있다.
 */
export async function testInquiryAnswer(question: string): Promise<Result<InquiryTestResult>> {
  const user = await requireDirector();
  if (!user) return fail("권한이 없습니다");
  const q = String(question ?? "").trim();
  if (q.length < 2) return fail("시험할 문의를 적어 주세요");
  if (q.length > TEST_MAX_LEN) return fail(`시험 문의는 ${TEST_MAX_LEN}자까지 쓸 수 있어요`);
  if (!process.env.GROQ_API_KEY) return fail("AI 키가 설정되지 않았습니다");
  try {
    const answer = await askInquiryAi(
      { channel: "FAMILY_CHAT", question: `학부모: ${q}`, actorId: user.id, feature: "문의 답변 (시험)" },
      await getInquiryAiSettings(),
    );
    if (!answer) return { ok: true, data: { kind: "none", reply: "", sources: [], searched: [] } };
    return {
      ok: true,
      data: { kind: answer.auto ? "answer" : "handoff", reply: answer.reply, sources: answer.sources, searched: answer.searched },
    };
  } catch (error) {
    console.error("[inquiry test]", error);
    return fail("AI가 응답하지 않았어요. 잠시 뒤 다시 시도해 주세요");
  }
}
