import type { NextRequest } from "next/server";

import { verifyCronSecret } from "@/lib/cron-auth";
import { checkVocabNoShows } from "@/lib/vocab-plan-core";

export const dynamic = "force-dynamic";

// 영단어 일일 시험 3일 연속 미응시 → 담당 운영진 앱 푸시. Vercel cron 매일 23:30 KST (vercel.json)
export async function GET(request: NextRequest) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  return Response.json({ ok: true, ...(await checkVocabNoShows()) });
}
