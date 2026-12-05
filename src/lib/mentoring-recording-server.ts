// 멘토링 녹음 — 서버 전용 (파일 저장·받아쓰기·보관 기간 정리).
// 규칙·계산은 mentoring-recording.ts (순수 함수).

import crypto from "node:crypto";

import { del, get, list, put } from "@vercel/blob";
import Groq, { toFile } from "groq-sdk";

import { prisma } from "@/lib/prisma";
import {
  AUDIO_EXTENSION_BY_MIME,
  RECORDING_RETENTION_DAYS,
  baseMimeType,
  cleanTranscript,
  type WhisperSegment,
} from "@/lib/mentoring-recording";

const BLOB_PREFIX = "mentoring-audio/";

// ── 저장소 ──────────────────────────────
// MENTORING_AUDIO_READ_WRITE_TOKEN(비공개 Blob 저장소)이 있으면 그쪽에 올린다.
// 없으면 기존 공개 저장소에 올리되 주소는 DB 에만 두고 브라우저에 내려 주지 않는다 (재생은 서버를 거친다).

type Store = { token: string | undefined; access: "public" | "private" };

function uploadStore(): Store {
  const privateToken = process.env.MENTORING_AUDIO_READ_WRITE_TOKEN;
  return privateToken
    ? { token: privateToken, access: "private" }
    : { token: process.env.BLOB_READ_WRITE_TOKEN, access: "public" };
}

/** 파일이 올라가 있는 저장소 — 저장소를 바꾼 뒤에도 옛 파일을 읽고 지울 수 있게 주소로 가린다. */
function storeOf(url: string): Store {
  return new URL(url).hostname.includes(".private.")
    ? { token: process.env.MENTORING_AUDIO_READ_WRITE_TOKEN, access: "private" }
    : { token: process.env.BLOB_READ_WRITE_TOKEN, access: "public" };
}

function allStores(): Store[] {
  const stores: Store[] = [
    { token: process.env.MENTORING_AUDIO_READ_WRITE_TOKEN, access: "private" },
    { token: process.env.BLOB_READ_WRITE_TOKEN, access: "public" },
  ];
  return stores.filter((s) => !!s.token);
}

export async function storeAudio(
  mentoringId: string,
  takeId: string,
  seq: number,
  audio: Buffer,
  mimeType: string,
): Promise<string> {
  const store = uploadStore();
  const ext = AUDIO_EXTENSION_BY_MIME[baseMimeType(mimeType)];
  const pathname = `${BLOB_PREFIX}${mentoringId}/${takeId}/${String(seq).padStart(3, "0")}-${crypto.randomUUID()}.${ext}`;
  const blob = await put(pathname, audio, {
    access: store.access,
    token: store.token,
    contentType: baseMimeType(mimeType),
    addRandomSuffix: false,
  });
  return blob.url;
}

export async function readAudio(url: string): Promise<Buffer | null> {
  const store = storeOf(url);
  const result = await get(url, { access: store.access, token: store.token });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}

export async function deleteAudio(urls: string[]): Promise<void> {
  const privateUrls = urls.filter((u) => storeOf(u).access === "private");
  const publicUrls = urls.filter((u) => storeOf(u).access === "public");
  if (privateUrls.length) await del(privateUrls, { token: process.env.MENTORING_AUDIO_READ_WRITE_TOKEN });
  if (publicUrls.length) await del(publicUrls, { token: process.env.BLOB_READ_WRITE_TOKEN });
}

/** 멘토링을 지우기 전에 부른다 — 줄은 FK cascade 로 지워지지만 음성 파일은 따로 지워야 한다. */
export async function deleteAudioOfMentorings(mentoringIds: string[]): Promise<void> {
  const rows = await prisma.mentoringRecordingSegment.findMany({
    where: { mentoringId: { in: mentoringIds } },
    select: { url: true },
  });
  if (rows.length) await deleteAudio(rows.map((r) => r.url));
}

// ── 받아쓰기 ──────────────────────────────

// Groq 음성 한도는 모델별로 따로 센다(기본 시간당 2시간·하루 8시간 분량). 앞 모델이 한도(429)면 뒤 모델로 넘긴다.
const TRANSCRIBE_MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"];

/**
 * 음성을 글로 옮긴다. 말소리가 없으면 "", 지금은 못 옮기면(한도·장애) null — null 은 나중에 다시 시도한다.
 */
export async function transcribeAudio(audio: Buffer, mimeType: string): Promise<string | null> {
  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  const type = baseMimeType(mimeType);
  const ext = AUDIO_EXTENSION_BY_MIME[type] ?? "webm";
  for (const model of TRANSCRIBE_MODELS) {
    try {
      const result = await groq.audio.transcriptions.create({
        file: await toFile(audio, `segment.${ext}`, { type }),
        model,
        language: "ko",
        temperature: 0,
        response_format: "verbose_json",
      });
      const segments = (result as { segments?: WhisperSegment[] }).segments;
      return segments ? cleanTranscript(segments) : result.text.trim();
    } catch (err) {
      if ((err as { status?: number })?.status === 429) continue;
      console.error("[mentoring-recording] 받아쓰기 실패:", err);
      return null;
    }
  }
  return null;
}

/** 아직 글로 못 옮긴 구간을 다시 옮긴다. 옮긴 뒤의 받아쓴 글을 구간 순서대로 돌려준다. */
export async function ensureTranscripts(
  segments: { id: string; url: string; mimeType: string; transcript: string | null }[],
): Promise<(string | null)[]> {
  const transcripts: (string | null)[] = [];
  // ponytail: 한 구간씩 차례로. 밀린 구간이 많아 느리면 3~4개씩 묶어 병렬로.
  for (const segment of segments) {
    if (segment.transcript !== null) {
      transcripts.push(segment.transcript);
      continue;
    }
    const audio = await readAudio(segment.url);
    const transcript = audio ? await transcribeAudio(audio, segment.mimeType) : null;
    if (transcript !== null) {
      await prisma.mentoringRecordingSegment.update({ where: { id: segment.id }, data: { transcript } });
    }
    transcripts.push(transcript);
  }
  return transcripts;
}

// ── 보관 기간 ──────────────────────────────

/**
 * 90일이 지난 음성 파일과 받아쓴 글을 지운다.
 * 파일은 저장소 목록에서 날짜로 고른다 — 학생·멘토링 삭제(cascade)로 줄만 먼저 사라진 파일도 같이 치운다.
 */
export async function purgeExpiredRecordings(now = new Date()) {
  const cutoff = new Date(now.getTime() - RECORDING_RETENTION_DAYS * 24 * 60 * 60 * 1000);

  let files = 0;
  for (const store of allStores()) {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: BLOB_PREFIX, cursor, token: store.token });
      const expired = page.blobs.filter((b) => b.uploadedAt < cutoff).map((b) => b.url);
      if (expired.length) {
        await del(expired, { token: store.token });
        files += expired.length;
      }
      cursor = page.cursor;
    } while (cursor);
  }

  // 파일을 먼저 지운다 — 중간에 실패하면 줄이 남아 다음 날 다시 시도된다.
  const { count: segments } = await prisma.mentoringRecordingSegment.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return { files, segments };
}
