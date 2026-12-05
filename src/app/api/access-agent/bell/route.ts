import { NextRequest, NextResponse } from "next/server";

import { BELL_POLL_SECONDS, authenticateBellDevice, bellPayloadFor, recordBellStatus } from "@/lib/bell-device";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 20_000;

/**
 * 종소리 PC 가 1분마다 부른다 — 종 설정(켜짐·음량·앞으로 여드레치 종 시각)을 돌려준다.
 * PC 가 가진 버전(bv)과 같으면 설정은 빼고 서버 시각(bellNow, PC 시계 보정용)만 준다.
 * 인증: Authorization: Bearer <종소리 PC 토큰>. (/api/access-agent 아래라 로그인 프록시를 거치지 않는다)
 */
export async function GET(request: NextRequest) {
  const now = new Date();
  const settings = await authenticateBellDevice(request.headers.get("authorization"), now);
  if (!settings) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const bell = bellPayloadFor(settings, now, request.nextUrl.searchParams.get("bv"));
  return NextResponse.json({ ok: true, pollSeconds: BELL_POLL_SECONDS, bellNow: now.getTime(), ...(bell ? { bell } : {}) });
}

/** 종소리 PC 의 상태 보고 — 울린 종·시험 재생 결과·오류·연결된 소리 장치 */
export async function POST(request: NextRequest) {
  const now = new Date();
  const settings = await authenticateBellDevice(request.headers.get("authorization"), now);
  if (!settings) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  await recordBellStatus(body, now);
  return NextResponse.json({ ok: true });
}
