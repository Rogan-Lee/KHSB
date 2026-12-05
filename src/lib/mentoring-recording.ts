// 멘토링 녹음 — 순수 규칙 (브라우저·서버 공용, 부수 효과 없음).
// 저장·받아쓰기 같은 서버 일은 mentoring-recording-server.ts 에 있다.

/** 음성 파일과 받아쓴 글을 두는 기간 */
export const RECORDING_RETENTION_DAYS = 90;

/** 한 구간 길이. 구간마다 따로 올리고 따로 받아쓴다 — 중간에 끊겨도 앞 구간은 남는다. */
export const SEGMENT_MS = 3 * 60 * 1000;
/** 구간 파일 상한. Vercel 함수 본문 한도(4.5MB)보다 작아야 한다. */
export const MAX_SEGMENT_BYTES = 4 * 1024 * 1024;
/** 이 크기를 넘기면 3분이 안 됐어도 구간을 넘긴다 (비트레이트를 안 지키는 브라우저 대비) */
export const ROTATE_AT_BYTES = 3 * 1024 * 1024;
/** 한 번의 녹음에 담을 수 있는 구간 수 (3분 × 60 = 3시간) */
export const MAX_SEGMENTS_PER_TAKE = 60;

export const AUDIO_EXTENSION_BY_MIME: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

/** "audio/webm;codecs=opus" → "audio/webm" */
export function baseMimeType(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

export function shouldRotateSegment(elapsedMs: number, bytes: number): boolean {
  return elapsedMs >= SEGMENT_MS || bytes >= ROTATE_AT_BYTES;
}

/**
 * 녹음을 듣고 받아쓴 글을 볼 수 있는 사람: 원장·시스템 관리자, 총괄 멘토,
 * 그 멘토링의 담당 멘토, 녹음한 본인.
 */
export function canAccessRecording(
  viewer: { id: string; role?: string | null },
  mentorId: string,
  recordedById?: string | null,
): boolean {
  return (
    viewer.role === "SUPER_ADMIN" ||
    viewer.role === "DIRECTOR" ||
    viewer.role === "HEAD_MENTOR" ||
    viewer.id === mentorId ||
    (!!recordedById && viewer.id === recordedById)
  );
}

// ── 받아쓰기 결과 정리 ──────────────────────────────

export type WhisperSegment = {
  text: string;
  no_speech_prob?: number;
  avg_logprob?: number;
};

// 조용한 구간에서 Whisper 가 지어내는 말. 실제로 무음 20초에 "감사합니다." 가 나왔다(2026-12-05).
const HALLUCINATION_PATTERN =
  /시청해\s?주셔서|구독과?\s?좋아요|자막\s?(제공|by)|MBC\s?뉴스|다음 영상에서/i;
// 현장 소음·마이크에 따라 조정할 값
const NO_SPEECH_PROB_MAX = 0.6;
const LOW_CONFIDENCE_LOGPROB = -0.5;
const SHORT_TEXT_CHARS = 12;

/** 지어낸 문장을 뺀 받아쓰기 본문. 말소리가 없으면 "". */
export function cleanTranscript(segments: WhisperSegment[]): string {
  return segments
    .filter((s) => {
      const text = s.text.trim();
      if (!text) return false;
      if ((s.no_speech_prob ?? 0) > NO_SPEECH_PROB_MAX) return false;
      if (HALLUCINATION_PATTERN.test(text)) return false;
      // 확신이 낮은 짧은 한마디는 대부분 지어낸 말
      if ((s.avg_logprob ?? 0) < LOW_CONFIDENCE_LOGPROB && text.length <= SHORT_TEXT_CHARS) return false;
      return true;
    })
    .map((s) => s.text.trim())
    .join(" ");
}

// ── 한 번의 녹음(take)으로 묶기 ──────────────────────────────

export type RecordingSegmentRow = {
  id: string;
  takeId: string;
  seq: number;
  durationSec: number;
  transcript: string | null;
  recordedById: string;
  recordedByName: string;
  createdAt: Date;
};

export type RecordingTake = {
  takeId: string;
  recordedById: string;
  recordedByName: string;
  startedAt: Date;
  durationSec: number;
  segments: {
    id: string;
    seq: number;
    /** 녹음 시작부터 이 구간 시작까지 (초) */
    offsetSec: number;
    durationSec: number;
    transcript: string | null;
  }[];
};

/** 구간 줄들을 녹음 단위로 묶는다. 최근 녹음이 앞. */
export function groupTakes(rows: RecordingSegmentRow[]): RecordingTake[] {
  const byTake = new Map<string, RecordingSegmentRow[]>();
  for (const row of rows) {
    const list = byTake.get(row.takeId);
    if (list) list.push(row);
    else byTake.set(row.takeId, [row]);
  }
  const takes = [...byTake.values()].map((list) => {
    const ordered = [...list].sort((a, b) => a.seq - b.seq);
    let offsetSec = 0;
    const segments = ordered.map((s) => {
      const segment = {
        id: s.id,
        seq: s.seq,
        offsetSec,
        durationSec: s.durationSec,
        transcript: s.transcript,
      };
      offsetSec += s.durationSec;
      return segment;
    });
    const startedAt = new Date(Math.min(...ordered.map((s) => s.createdAt.getTime())));
    return {
      takeId: ordered[0].takeId,
      recordedById: ordered[0].recordedById,
      recordedByName: ordered[0].recordedByName,
      startedAt,
      durationSec: offsetSec,
      segments,
    };
  });
  return takes.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
}

export function formatClock(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

// ── 기록 초안 ──────────────────────────────

export const DRAFT_KEYS = ["content", "improvements", "weaknesses", "nextGoals"] as const;
export type DraftKey = (typeof DRAFT_KEYS)[number];
export type RecordingDraft = Record<DraftKey, string>;

/**
 * 초안을 기록 칸에 넣는다. 빈 칸은 채우고, 멘토가 이미 적어 둔 칸은 지우지 않고 아래에 덧붙인다.
 */
export function mergeDraft<T extends Record<DraftKey, string>>(current: T, draft: RecordingDraft): T {
  const next = { ...current };
  for (const key of DRAFT_KEYS) {
    const addition = draft[key].trim();
    if (!addition) continue;
    const existing = current[key].trim();
    (next as Record<DraftKey, string>)[key] = existing ? `${existing}\n\n${addition}` : addition;
  }
  return next;
}

export function buildRecordingDraftPrompt(
  studentName: string,
  grade: string,
  transcript: string,
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = `당신은 관리형 독서실에서 멘토의 기록 작성을 돕습니다.
멘토와 학생이 나눈 멘토링 대화를 받아쓴 글을 읽고, 멘토링 기록 초안을 정리합니다.

반드시 지켜야 할 규칙:
- 받아쓴 글에 실제로 나온 내용만 씁니다. 나오지 않은 과목·교재·점수·계획을 지어내지 않습니다.
- 받아쓴 글은 자동 변환이라 틀린 낱말이 섞여 있습니다. 앞뒤 흐름으로 바로잡되, 확실하지 않은 숫자나 이름은 쓰지 않습니다.
- 대화와 상관없이 끼어든 말(예: "시청해 주셔서 감사합니다")과 잡담은 뺍니다.
- 멘토가 나중에 고쳐 쓰는 초안입니다. 꾸미는 말 없이 사실 위주로 짧게 씁니다.
- 각 항목은 "- " 로 시작하는 줄 여러 개로 씁니다. 문장은 "~함", "~하기로 함" 처럼 끝냅니다.
- 근거가 없는 항목은 빈 문자열("")로 둡니다.
- 한자는 쓰지 않습니다.
- 반드시 JSON 형식으로만 응답합니다.`;

  const userPrompt = `학생: ${studentName} (${grade})

아래는 오늘 멘토링 대화를 받아쓴 글입니다. 누가 말했는지는 구분되어 있지 않습니다.

받아쓴 글:
${transcript}

JSON 형식으로만 응답하세요:
{
  "content": "오늘 멘토링에서 다룬 내용 (과목·교재·진도·점검한 것)",
  "improvements": "지난번보다 나아진 점",
  "weaknesses": "부족하거나 보완이 필요한 점",
  "nextGoals": "다음 멘토링까지 하기로 한 일과 목표"
}`;

  return { systemPrompt, userPrompt };
}

/** AI 응답에서 초안 네 칸을 꺼낸다. 문자열이 아닌 값은 버린다. */
export function parseRecordingDraft(raw: string): RecordingDraft {
  const match = raw.match(/```(?:json)?\s*([\s\S]*?)```/) ?? raw.match(/(\{[\s\S]*\})/);
  const parsed: unknown = JSON.parse((match ? match[1] : raw).trim());
  const source = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
  const draft = {} as RecordingDraft;
  for (const key of DRAFT_KEYS) {
    const value = source[key];
    draft[key] = typeof value === "string" ? value.trim() : "";
  }
  return draft;
}

// ── 재생 ──────────────────────────────

/**
 * Range 요청 헤더("bytes=0-1023", "bytes=500-", "bytes=-500")를 읽는다. 사파리는 Range 응답(206)이 없으면 재생하지 않는다.
 * 헤더가 없거나 읽을 수 없으면 null (전체를 200 으로), 범위가 파일 밖이면 "invalid" (416).
 */
export function parseByteRange(
  header: string | null,
  size: number,
): { start: number; end: number } | "invalid" | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  let start: number;
  let end: number;
  if (!match[1]) {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}
