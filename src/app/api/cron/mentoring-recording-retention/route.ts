import type { NextRequest } from "next/server";

import { verifyCronSecret } from "@/lib/cron-auth";
import { purgeExpiredRecordings } from "@/lib/mentoring-recording-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 매일 KST 04:30 (vercel.json "30 19 * * *") — 90일이 지난 멘토링 녹음(음성 파일·받아쓴 글)을 지운다.
 * 멘토가 저장한 멘토링 기록 본문은 그대로 남는다.
 */
export async function GET(request: NextRequest) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;
  return Response.json({ ok: true, ...(await purgeExpiredRecordings()) });
}
