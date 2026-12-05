"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { auth } from "@/lib/auth";
import { MobileApiError } from "@/lib/mobile-auth";
import { draftParentInquiryReply, replyToParentInquiry } from "@/lib/parent-inquiry-reply";
import { confirmInstructionDone, getParentRequestInbox } from "@/lib/parent-request-inbox";
import { isAnyStaff } from "@/lib/roles";
import {
  ackInstruction,
  discardInstructionDraft,
  draftInstructionFromRequest,
  getInstructionInbox,
  getStudentInstructionsForStaff,
  listInstructionsForStudent,
  sendInstruction,
  sendInstructionPushes,
} from "@/lib/student-instructions";
import { validateMagicLink } from "@/lib/student-auth";

// 전달 사항 — 웹 운영진 화면(소통 › 학부모 요청, 학생 상세, 멘토링 상세)과 학생 웹 포털.
// 로직은 src/lib/student-instructions.ts (모바일 API 와 공용).

type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };

async function requireStaff() {
  const session = await auth();
  if (!session?.user?.id || !isAnyStaff(session.user.role)) throw new Error("권한이 없습니다");
  return { id: session.user.id, name: session.user.name };
}

/** 사용자에게 보여 줄 오류만 문구로 — 운영 빌드는 던진 오류 문구를 가린다 */
async function attempt<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof MobileApiError) return { ok: false, error: error.message };
    console.error("[student-instructions]", error);
    return { ok: false, error: "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요" };
  }
}

// ─── 운영진 ───────────────────────────────────────────────────────────

export async function getInstructionInboxAction() {
  await requireStaff();
  return getInstructionInbox();
}

export async function getStudentInstructionsAction(studentId: string) {
  await requireStaff();
  return getStudentInstructionsForStaff(studentId);
}

/** 지시 보내기 — AI 초안 승인(draftId) · 학부모 요청 처리(requestId) · 바로 지시(studentId 만) */
export async function sendInstructionAction(input: {
  studentId: string;
  content: string;
  requestId?: string;
  draftId?: string;
}) {
  const staff = await requireStaff();
  return attempt(async () => {
    const { item, push } = await sendInstruction(staff, input);
    after(() => sendInstructionPushes(push));
    revalidatePath("/instructions");
    revalidatePath(`/students/${item.student.id}`);
    revalidatePath("/attendance");
    return item;
  });
}

export async function discardInstructionDraftAction(id: string) {
  await requireStaff();
  return attempt(async () => {
    await discardInstructionDraft(id);
    revalidatePath("/instructions");
  });
}

/** AI 초안 다시 만들기 */
export async function regenerateInstructionDraftAction(requestId: string) {
  await requireStaff();
  return attempt(async () => {
    const draft = await draftInstructionFromRequest(requestId, { force: true });
    if (!draft) {
      throw new MobileApiError("AI가 이 요청에서 학생에게 전달할 내용을 찾지 못했어요. 직접 적어 주세요", 422);
    }
    revalidatePath("/instructions");
    return draft;
  });
}

/** 이행 확인 — 학생에게 전달한 글을 실제로 지켰는지 운영진이 남긴다. undo 면 되돌린다 */
export async function confirmInstructionDoneAction(input: { id: string; note?: string; undo?: boolean }) {
  const staff = await requireStaff();
  return attempt(async () => {
    const { studentId } = await confirmInstructionDone(staff, input);
    revalidatePath("/instructions");
    revalidatePath(`/students/${studentId}`);
  });
}

/** 학부모 요청 한 건의 흐름(요청 → 답장 → 전달 → 학생 확인 → 이행 확인)과 처리 전 건수 */
export async function getParentRequestInboxAction() {
  await requireStaff();
  return getParentRequestInbox();
}

/** 학부모 문의에 답장 — 저장·확인 처리 뒤 학부모 앱에 알린다 */
export async function replyParentInquiryAction(input: { requestId: string; content: string }) {
  const staff = await requireStaff();
  return attempt(async () => {
    const { studentId } = await replyToParentInquiry(staff, input);
    revalidatePath("/instructions");
    revalidatePath(`/students/${studentId}`);
    revalidatePath("/attendance");
  });
}

/** 학부모 요청 답장 초안 (AI) + 근거 문서 — 고쳐서 보내는 용도라 저장하지 않는다 */
export async function draftParentInquiryReplyAction(requestId: string) {
  const staff = await requireStaff();
  return attempt(async () => {
    const draft = await draftParentInquiryReply(requestId, staff.id);
    if (!draft) throw new MobileApiError("초안을 만들지 못했어요. 직접 적어 주세요", 422);
    return draft;
  });
}

// ─── 학생 웹 포털 (/s/[token]) ────────────────────────────────────────

async function requirePortalStudent(studentToken: string) {
  const session = await validateMagicLink(studentToken);
  if (!session) throw new Error("권한이 없습니다");
  return session.student;
}

export async function listMyInstructions(params: { studentToken: string }) {
  const student = await requirePortalStudent(params.studentToken);
  return listInstructionsForStudent(student.id);
}

export async function ackMyInstruction(params: { studentToken: string; id: string }) {
  const student = await requirePortalStudent(params.studentToken);
  return attempt(async () => {
    await ackInstruction(student.id, params.id);
    revalidatePath("/instructions");
    revalidatePath(`/students/${student.id}`);
  });
}
