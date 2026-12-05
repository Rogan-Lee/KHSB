import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";

import { mobileApiErrorResponse, mobileJson, requireMobileAnyStaff } from "@/lib/mobile-auth";
import { recordInstructionResult } from "@/lib/student-instructions";

/** 지시한 뒤의 결과 남기기 — POST { note } (학부모 요청으로 보낸 지시만, 요청한 학부모에게 전달) */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const [user, { id }, body] = await Promise.all([requireMobileAnyStaff(request), context.params, request.json()]);
    const item = await recordInstructionResult(user, id, body);
    revalidatePath("/instructions");
    revalidatePath(`/students/${item.student.id}`);
    return mobileJson({ item });
  } catch (error) {
    return mobileApiErrorResponse(error);
  }
}
