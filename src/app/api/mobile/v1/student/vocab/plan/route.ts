import type { NextRequest } from "next/server";

import { mobileApiErrorResponse, mobileJson, requireMobileStudent } from "@/lib/mobile-auth";
import { getStudentVocabPlan } from "@/lib/vocab-plan-core";

/** 영단어 진도 — 진도 계획·상태(plan, 진도 대상이 아니면 null) + 추가 시험(extras) + 연기 내역 */
export async function GET(request: NextRequest) {
  try {
    const student = await requireMobileStudent(request);
    return mobileJson(await getStudentVocabPlan(student.id));
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
