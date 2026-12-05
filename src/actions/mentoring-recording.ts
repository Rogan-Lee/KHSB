"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { groqChat } from "@/lib/groq";
import { prisma } from "@/lib/prisma";
import { isFullAccess, requireStaff } from "@/lib/roles";
import {
  buildRecordingDraftPrompt,
  canAccessRecording,
  parseRecordingDraft,
} from "@/lib/mentoring-recording";
import { deleteAudio, ensureTranscripts } from "@/lib/mentoring-recording-server";

// 타입 재노출은 별칭으로만 — "use server" 모듈의 `export type { X }` 는 turbopack 에서 런타임 오류를 낸다 (ai-enhance.ts 참고)
// 안내 문구는 던지지 않고 돌려준다 — 운영 빌드에서는 서버 액션이 던진 오류 문구가 가려진다.
export type RecordingDraftResult =
  | {
      ok: true;
      draft: import("@/lib/mentoring-recording").RecordingDraft;
      /** 아직 글로 못 옮겨 초안에 빠진 구간 수 */
      missingSegments: number;
    }
  | { ok: false; message: string };

/**
 * 녹음 한 건을 받아쓴 글로 멘토링 기록 초안(내용·개선된 점·부족한 점·다음 목표)을 만든다.
 * 저장하지 않고 돌려주기만 한다 — 멘토가 확인하고 고친 뒤 저장한다.
 */
export async function draftMentoringFromRecording(
  mentoringId: string,
  takeId: string,
): Promise<RecordingDraftResult> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  const mentoring = await prisma.mentoring.findUnique({
    where: { id: mentoringId },
    select: {
      mentorId: true,
      studentId: true,
      student: { select: { name: true, grade: true } },
      mentor: { select: { name: true } },
    },
  });
  if (!mentoring) return { ok: false, message: "멘토링을 찾을 수 없습니다" };

  const segments = await prisma.mentoringRecordingSegment.findMany({
    where: { mentoringId, takeId },
    orderBy: { seq: "asc" },
    select: { id: true, url: true, mimeType: true, transcript: true, recordedById: true },
  });
  if (segments.length === 0) return { ok: false, message: "녹음을 찾을 수 없습니다" };
  // 초안은 받아쓴 글에서 나오므로 녹음을 들을 수 있는 사람만 만든다
  if (!canAccessRecording(session.user, mentoring.mentorId, segments[0].recordedById)) {
    throw new Error("Forbidden");
  }

  const who = { studentId: mentoring.studentId, actorId: session.user.id };
  const transcripts = await ensureTranscripts(segments, who);
  const missingSegments = transcripts.filter((t) => t === null).length;
  const transcript = transcripts.filter(Boolean).join("\n");
  if (!transcript.trim()) {
    return {
      ok: false,
      message:
        missingSegments > 0
          ? "아직 녹음을 글로 옮기지 못했습니다. 잠시 후 다시 시도해주세요."
          : "녹음에서 말소리를 찾지 못했습니다",
    };
  }

  const prompt = buildRecordingDraftPrompt(mentoring.student.name, mentoring.student.grade, transcript);
  let raw: string;
  try {
    // groqChat 이 학생·멘토·다른 재원생 이름을 가명으로 바꾸고 연락처·민감 문장을 뺀 뒤 보내고, 전송 이력을 남긴다
    raw = await groqChat({
      feature: "멘토링 녹음 초안",
      targets: [{ name: mentoring.student.name }, { name: mentoring.mentor.name, label: "멘토" }],
      ...who,
      messages: [
        { role: "system", content: prompt.systemPrompt },
        { role: "user", content: prompt.userPrompt },
      ],
      options: { temperature: 0.2, max_tokens: 3000, response_format: { type: "json_object" } },
    });
  } catch (err) {
    console.error("[draftMentoringFromRecording] Groq 호출 실패:", err);
    return {
      ok: false,
      message:
        (err as { status?: number })?.status === 429
          ? "AI 사용량 한도에 도달했습니다. 잠시 후 다시 시도해주세요."
          : "AI 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
    };
  }

  try {
    return { ok: true, draft: parseRecordingDraft(raw), missingSegments };
  } catch {
    return { ok: false, message: "AI 응답을 읽지 못했습니다. 다시 시도해주세요." };
  }
}

/** 녹음 한 건(음성 파일·받아쓴 글)을 지운다 — 녹음한 본인 또는 원장·시스템 관리자. */
export async function deleteMentoringRecording(mentoringId: string, takeId: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  const segments = await prisma.mentoringRecordingSegment.findMany({
    where: { mentoringId, takeId },
    select: { id: true, url: true, recordedById: true },
  });
  if (segments.length === 0) return;
  if (!isFullAccess(session.user.role) && segments.some((s) => s.recordedById !== session.user.id)) {
    throw new Error("Forbidden");
  }

  await deleteAudio(segments.map((s) => s.url));
  await prisma.mentoringRecordingSegment.deleteMany({ where: { id: { in: segments.map((s) => s.id) } } });
  revalidatePath(`/mentoring/${mentoringId}`);
}
