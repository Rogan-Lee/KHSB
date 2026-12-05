import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";

import { mobileApiErrorResponse, mobileJson, requireMobileAnyStaff } from "@/lib/mobile-auth";
import { recordParentReply } from "@/lib/student-instructions";

/** 학부모에게 직접 보낸 답장 기록 — POST { text } (학부모 요청으로 보낸 지시만, 보낸 글·사람·시각을 남긴다) */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const [user, { id }, body] = await Promise.all([requireMobileAnyStaff(request), context.params, request.json()]);
    const item = await recordParentReply(user, id, body);
    revalidatePath("/instructions");
    revalidatePath(`/students/${item.student.id}`);
    return mobileJson({ item });
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
