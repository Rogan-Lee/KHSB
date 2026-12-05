"use server";

import { auth } from "@/lib/auth";
import { requireStaff } from "@/lib/roles";

/** 서버 시각(ms) — 종소리 화면이 기기 시계가 틀려도 제시각에 울리도록 맞춰 보는 용도 */
export async function getServerNow(): Promise<number> {
  const session = await auth();
  if (!session) throw new Error("Unauthorized");
  requireStaff(session.user.role);
  return Date.now();
}
