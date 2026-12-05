import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isStaff } from "@/lib/roles";
import { canAccessRecording, parseByteRange } from "@/lib/mentoring-recording";
import { readAudio } from "@/lib/mentoring-recording-server";

export const runtime = "nodejs";

/**
 * 멘토링 녹음 한 구간 듣기. 음성 주소를 브라우저에 주지 않고 서버가 권한을 본 뒤 내려 준다.
 * 들을 수 있는 사람: 원장·시스템 관리자, 총괄 멘토, 담당 멘토, 녹음한 본인 (canAccessRecording).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; segmentId: string }> },
) {
  const session = await auth();
  if (!session?.user || !isStaff(session.user.role)) {
    return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
  }
  const { id: mentoringId, segmentId } = await params;

  const segment = await prisma.mentoringRecordingSegment.findUnique({
    where: { id: segmentId },
    select: {
      mentoringId: true,
      url: true,
      mimeType: true,
      recordedById: true,
      mentoring: { select: { mentorId: true } },
    },
  });
  if (!segment || segment.mentoringId !== mentoringId) {
    return NextResponse.json({ error: "녹음을 찾을 수 없습니다" }, { status: 404 });
  }
  if (!canAccessRecording(session.user, segment.mentoring.mentorId, segment.recordedById)) {
    return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
  }

  const audio = await readAudio(segment.url);
  if (!audio) {
    return NextResponse.json({ error: "녹음 파일을 찾을 수 없습니다" }, { status: 404 });
  }

  const headers = {
    "Content-Type": segment.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const range = parseByteRange(request.headers.get("range"), audio.length);
  if (range === "invalid") {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${audio.length}` } });
  }
  if (range) {
    return new Response(new Uint8Array(audio.subarray(range.start, range.end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${audio.length}` },
    });
  }
  return new Response(new Uint8Array(audio), { headers });
}
