import type { NextRequest } from "next/server";

import { mobileApiErrorResponse, mobileJson, requireMobileStudent } from "@/lib/mobile-auth";
import { startRetake } from "@/lib/vocab-plan-core";

/**
 * 재시험 시작(열린 재시험이 있으면 이어 보기) — attemptId 는 첫 응시(본시험) id. 응답 { attemptId }
 * 첫 응시에서 틀린 단어만, 회차가 바뀌어도 같은 단어 묶음.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ attemptId: string }> }) {
  try {
    const [student, { attemptId }] = await Promise.all([requireMobileStudent(request), context.params]);
    const started = await startRetake(student.id, attemptId);
    return mobileJson({ attemptId: started.attemptId });
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
