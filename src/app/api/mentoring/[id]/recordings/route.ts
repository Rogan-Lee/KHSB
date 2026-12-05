import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isStaff } from "@/lib/roles";
import {
  AUDIO_EXTENSION_BY_MIME,
  MAX_SEGMENT_BYTES,
  MAX_SEGMENTS_PER_TAKE,
  SEGMENT_MS,
  baseMimeType,
} from "@/lib/mentoring-recording";
import { deleteAudio, storeAudio, transcribeAudio } from "@/lib/mentoring-recording-server";

export const runtime = "nodejs";
export const maxDuration = 60;

const TAKE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// 구간 넘김이 조금 늦어질 수 있어 여유를 둔다
const MAX_DURATION_SEC = SEGMENT_MS / 1000 + 60;

/**
 * 멘토링 녹음 한 구간 올리기. 브라우저가 3분 안팎으로 끊어 구간마다 부른다.
 *
 * multipart/form-data: file(음성 ≤4MB) · takeId(UUID) · seq(0부터) · durationSec
 * 응답: { id, transcribed } — transcribed=false 면 받아쓰기는 나중에 다시 시도된다.
 * 같은 (takeId, seq) 를 다시 보내면 이미 저장된 구간을 그대로 돌려준다 (재시도 안전).
 *
 * 인증: 스태프 — 멘토링 기록을 쓸 수 있는 사람과 같다 (updateMentoring 기준).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user || !isStaff(session.user.role)) {
    return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
  }
  const { id: mentoringId } = await params;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "잘못된 요청 형식" }, { status: 400 });
  }

  const file = formData.get("file");
  const takeId = formData.get("takeId");
  const seq = Number(formData.get("seq"));
  const durationSec = Number(formData.get("durationSec"));

  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "녹음 파일이 없습니다" }, { status: 400 });
  }
  if (typeof takeId !== "string" || !TAKE_ID_PATTERN.test(takeId)) {
    return NextResponse.json({ error: "녹음 정보가 올바르지 않습니다" }, { status: 400 });
  }
  if (!Number.isInteger(seq) || seq < 0 || seq >= MAX_SEGMENTS_PER_TAKE) {
    return NextResponse.json({ error: "녹음이 너무 깁니다. 끝내고 새로 시작해 주세요" }, { status: 400 });
  }
  if (!Number.isInteger(durationSec) || durationSec < 1 || durationSec > MAX_DURATION_SEC) {
    return NextResponse.json({ error: "녹음 정보가 올바르지 않습니다" }, { status: 400 });
  }
  if (file.size > MAX_SEGMENT_BYTES) {
    return NextResponse.json({ error: "녹음 파일이 너무 큽니다" }, { status: 413 });
  }
  const mimeType = baseMimeType(file.type);
  if (!AUDIO_EXTENSION_BY_MIME[mimeType]) {
    return NextResponse.json({ error: "지원하지 않는 녹음 형식입니다" }, { status: 415 });
  }

  const mentoring = await prisma.mentoring.findUnique({ where: { id: mentoringId }, select: { studentId: true } });
  if (!mentoring) {
    return NextResponse.json({ error: "멘토링 기록을 찾을 수 없습니다" }, { status: 404 });
  }

  const key = { mentoringId_takeId_seq: { mentoringId, takeId, seq } };
  const existing = await prisma.mentoringRecordingSegment.findUnique({
    where: key,
    select: { id: true, transcript: true },
  });
  if (existing) {
    return NextResponse.json({ id: existing.id, transcribed: existing.transcript !== null });
  }

  const audio = Buffer.from(await file.arrayBuffer());

  let url: string;
  try {
    url = await storeAudio(mentoringId, takeId, seq, audio, mimeType);
  } catch (err) {
    console.error("[mentoring-recording] 저장 실패:", err);
    return NextResponse.json({ error: "녹음을 저장하지 못했습니다" }, { status: 500 });
  }

  let segmentId: string;
  try {
    const created = await prisma.mentoringRecordingSegment.create({
      data: {
        mentoringId,
        takeId,
        seq,
        url,
        mimeType,
        sizeBytes: file.size,
        durationSec,
        recordedById: session.user.id,
        recordedByName: session.user.name ?? "",
      },
      select: { id: true },
    });
    segmentId = created.id;
  } catch (err) {
    // 줄을 못 만들면 방금 올린 파일이 주인 없이 남는다 — 지우고 끝낸다.
    await deleteAudio([url]).catch(() => {});
    // 같은 구간이 동시에 두 번 올라온 경우 — 먼저 저장된 쪽을 돌려준다
    const raced = await prisma.mentoringRecordingSegment.findUnique({
      where: key,
      select: { id: true, transcript: true },
    });
    if (raced) return NextResponse.json({ id: raced.id, transcribed: raced.transcript !== null });
    console.error("[mentoring-recording] 기록 실패:", err);
    return NextResponse.json({ error: "녹음을 저장하지 못했습니다" }, { status: 500 });
  }

  // 받아쓰기는 실패해도 올리기는 성공이다 — transcript 가 null 로 남아 초안을 만들 때 다시 시도한다.
  const transcript = await transcribeAudio(audio, mimeType, {
    studentId: mentoring.studentId,
    actorId: session.user.id,
  });
  if (transcript !== null) {
    await prisma.mentoringRecordingSegment.update({ where: { id: segmentId }, data: { transcript } });
  }
  return NextResponse.json({ id: segmentId, transcribed: transcript !== null });
}
