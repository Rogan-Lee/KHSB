"use server";

import { after } from "next/server";
import { auth } from "@/lib/auth";
import { requireStaff } from "@/lib/roles";
import { sendApprovalPush, vocabDeferralPush } from "@/lib/mobile-staff-approvals";
import { invalidateVocabTodo } from "@/lib/mobile-vocab";
import {
  decideVocabDeferral,
  listVocabDeferrals,
  type StaffDeferralView,
} from "@/lib/vocab-plan-core";

// 웹 신청함 — 영단어 시험 사유 연기. 핵심 로직은 src/lib/vocab-plan-core.ts (모바일 승인함과 공용).

export type { StaffDeferralView } from "@/lib/vocab-plan-core";

async function requireStaffSession() {
  const session = await auth();
  requireStaff(session?.user?.role);
  return session!.user;
}

/** 대기 전부 + 최근 14일 처리 내역 */
export async function listVocabDeferralsForStaff(): Promise<StaffDeferralView[]> {
  await requireStaffSession();
  const [pending, history] = await Promise.all([
    listVocabDeferrals({ history: false }),
    listVocabDeferrals({ history: true }),
  ]);
  return [...pending, ...history];
}

/** 연기 신청 승인/거절 — 승인하면 그 기간이 학생 수업일에서 빠져 이후 일정이 밀린다. 학생(학부모 신청이면 학부모도)에게 푸시 */
export async function decideVocabDeferralAction(id: string, decision: "approve" | "reject") {
  const user = await requireStaffSession();
  if (decision !== "approve" && decision !== "reject") throw new Error("잘못된 요청입니다");
  // revalidatePath("/approvals", "/vocab-test") 는 core 가 한다
  const d = await decideVocabDeferral(id, decision, { id: user.id, name: user.name ?? null });
  invalidateVocabTodo(d.student.id);
  const push = vocabDeferralPush({ ...d, studentId: d.student.id }, null);
  after(() => sendApprovalPush(push));
  return { ok: true };
}
