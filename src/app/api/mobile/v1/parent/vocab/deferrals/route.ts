import type { NextRequest } from "next/server";

import { MobileApiError, mobileApiErrorResponse, mobileJson } from "@/lib/mobile-auth";
import { requireParentAndChild, requireParentChildFromQuery } from "@/lib/mobile-parent-services";
import { prisma } from "@/lib/prisma";
import { createVocabDeferral, listStudentDeferrals } from "@/lib/vocab-plan-core";

/** 자녀 영단어 시험 연기 신청 내역 — GET ?studentId= → DeferralView[] */
export async function GET(request: NextRequest) {
  try {
    const { child } = await requireParentChildFromQuery(request);
    return mobileJson(await listStudentDeferrals(child.id));
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}

/**
 * 연기 신청 — POST ?studentId= body { fromDate, toDate?, reason } → DeferralView. 직원 승인 후 일정이 밀린다.
 * studentId 는 쿼리(앱) 또는 본문 어느 쪽이든 받는다.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => {
      throw new MobileApiError("요청 형식을 확인하세요", 400);
    })) as { studentId?: unknown; fromDate?: unknown; toDate?: unknown; reason?: unknown } | null;
    const { parent, child } = await requireParentAndChild(
      request,
      request.nextUrl.searchParams.get("studentId") ?? body?.studentId,
    );
    const me = await prisma.authUser.findUnique({ where: { id: parent.authUserId }, select: { name: true } });
    return mobileJson(
      await createVocabDeferral(
        { id: child.id, name: child.name },
        { fromDate: body?.fromDate, toDate: body?.toDate, reason: body?.reason },
        { by: "PARENT", name: me?.name ?? null },
      ),
    );
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
