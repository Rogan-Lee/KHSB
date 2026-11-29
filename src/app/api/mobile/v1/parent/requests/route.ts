import type { NextRequest } from "next/server";

import { mobileApiErrorResponse, mobileJson } from "@/lib/mobile-auth";
import { getParentRequests } from "@/lib/mobile-parent-requests";
import { requireParentChildFromQuery } from "@/lib/mobile-parent-services";

/** 학부모 — 자녀의 쪽잠·네트워크 사용 신청 기록 (최근 30일) — GET ?studentId= */
export async function GET(request: NextRequest) {
  try {
    const { child } = await requireParentChildFromQuery(request);
    return mobileJson(await getParentRequests(child.id));
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
