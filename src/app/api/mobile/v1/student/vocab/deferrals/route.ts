import type { NextRequest } from "next/server";

import { MobileApiError, mobileApiErrorResponse, mobileJson, requireMobileStudent } from "@/lib/mobile-auth";
import { createVocabDeferral, listStudentDeferrals } from "@/lib/vocab-plan-core";

/** 영단어 시험 연기 신청 내역 — DeferralView[] (최근 시작일순 50건) */
export async function GET(request: NextRequest) {
  try {
    const student = await requireMobileStudent(request);
    return mobileJson(await listStudentDeferrals(student.id));
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}

/** 연기 신청 — body { fromDate, toDate?, reason } ("YYYY-MM-DD", 지난 날짜는 3일 전까지) → DeferralView. 직원 승인 후 일정이 밀린다 */
export async function POST(request: NextRequest) {
  try {
    const [student, body] = await Promise.all([
      requireMobileStudent(request),
      request.json().catch(() => {
        throw new MobileApiError("요청 형식을 확인하세요", 400);
      }),
    ]);
    const input = (body ?? {}) as { fromDate?: unknown; toDate?: unknown; reason?: unknown };
    return mobileJson(
      await createVocabDeferral(
        { id: student.id, name: student.name },
        { fromDate: input.fromDate, toDate: input.toDate, reason: input.reason },
        { by: "STUDENT", name: student.name },
      ),
    );
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
