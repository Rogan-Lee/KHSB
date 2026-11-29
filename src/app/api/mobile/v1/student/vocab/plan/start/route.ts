import type { NextRequest } from "next/server";

import { MobileApiError, mobileApiErrorResponse, mobileJson, requireMobileStudent } from "@/lib/mobile-auth";
import { startPlanItem } from "@/lib/vocab-plan-core";

/**
 * 진도 시험 시작(이미 시작했으면 이어 보기) — body { kind: "DAILY" | "WEEKLY", dayFrom, reviewed? }
 * 응답 { attemptId } → 기존 응시 화면(/student/vocab/[attemptId]/start …)으로 푼다.
 */
export async function POST(request: NextRequest) {
  try {
    const [student, body] = await Promise.all([
      requireMobileStudent(request),
      request.json().catch(() => {
        throw new MobileApiError("요청 형식을 확인하세요", 400);
      }),
    ]);
    const input = (body ?? {}) as { kind?: unknown; dayFrom?: unknown; reviewed?: unknown };
    const { attemptId } = await startPlanItem(student.id, {
      kind: input.kind,
      dayFrom: input.dayFrom,
      reviewed: input.reviewed,
    });
    return mobileJson({ attemptId });
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
