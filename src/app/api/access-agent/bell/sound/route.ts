import { NextRequest, NextResponse } from "next/server";

import { authenticateBellDevice, bellSoundVersion, bellWavFor } from "@/lib/bell-device";

export const dynamic = "force-dynamic";

/**
 * 종소리 PC 가 음원(WAV)을 받아 간다 — 설정의 soundVersion 이 바뀌었을 때만 부른다(음원이나 음량을 바꿨을 때).
 * ?kind=start|end. 인증: Authorization: Bearer <종소리 PC 토큰>.
 * 음원을 서버에서 만들어 주므로, 음원을 늘리거나 고쳐도 PC 에 다시 설치할 필요가 없다.
 */
export async function GET(request: NextRequest) {
  const settings = await authenticateBellDevice(request.headers.get("authorization"), new Date());
  if (!settings) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const kind = request.nextUrl.searchParams.get("kind");
  if (kind !== "start" && kind !== "end") return NextResponse.json({ error: "kind 는 start 또는 end" }, { status: 400 });
  const wav = bellWavFor(settings, kind);
  return new NextResponse(Buffer.from(wav), {
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(wav.length),
      "Cache-Control": "no-store",
      "X-Bell-Sound-Version": encodeURIComponent(bellSoundVersion(settings)),
    },
  });
}
