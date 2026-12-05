import { after, type NextRequest } from "next/server";

import { mobileApiErrorResponse, mobileJson } from "@/lib/mobile-auth";
import { createParentInquiry, listParentInquiries } from "@/lib/mobile-parent-inquiries";
import {
  requireParentChildFromBody,
  requireParentChildFromQuery,
} from "@/lib/mobile-parent-services";
import { afterParentRequestCreated } from "@/lib/student-instructions";

/** 원장님께 문의 — 내가 보낸 문의 목록(확인 여부) — GET ?studentId= · 지도 요청만: &kind=GUIDE */
export async function GET(request: NextRequest) {
  try {
    const { parent, child } = await requireParentChildFromQuery(request);
    const guideOnly = request.nextUrl.searchParams.get("kind") === "GUIDE";
    return mobileJson(await listParentInquiries(parent.authUserId, child, { guideOnly }));
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}

/** 문의 보내기 — POST { studentId, kind: CONSULT|ATTENDANCE|STUDY|ETC|GUIDE, content } (GUIDE = 지도 요청) */
export async function POST(request: NextRequest) {
  try {
    const { parent, child, body } = await requireParentChildFromBody(request);
    const created = await createParentInquiry(parent.authUserId, child, body);
    after(() => afterParentRequestCreated(created.id));
    return mobileJson(created);
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
