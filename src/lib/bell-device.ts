import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import {
  BELL_SOUNDS_VERSION,
  DEFAULT_BELL_SOUND,
  cleanBellRepeat,
  isBellSoundId,
  renderBell,
  wavBytes,
  type BellKind,
} from "@/lib/bell-sounds";
import { bellsFor, type Bell } from "@/lib/class-periods";
import { prisma } from "@/lib/prisma";

// 교시 종소리를 시설의 PC 한 대(조교들이 쓰는 PC 등)에서 울리기 위한 설정·상태.
// 그 PC 에 깔린 종소리 프로그램(public/access-agent/bell.mjs)이 1분마다 /api/access-agent/bell 로 설정을 받아 간다.
// 새 테이블 없이 AppSetting 두 줄만 쓴다 — 종을 울리는 PC 는 한 대다. 인증은 이 PC 전용 토큰(해시만 저장).

export const BELL_DEVICE_KEY = "bell.device";
export const BELL_STATUS_KEY = "bell.status";

/** PC 가 설정을 확인하러 오는 간격(초) */
export const BELL_POLL_SECONDS = 60;
/** PC 에 미리 내려 주는 날 수 — 서버와 끊겨도 이만큼은 혼자 울린다 */
const BELL_DAYS = 8;
// ponytail: 블루투스 스피커 절전 방지 소리의 세기 — 스피커에 따라 조절이 필요하면 여기서 바꾼다(장비 재설치 불필요).
//   웅 소리가 들리면 낮추고, 스피커가 그래도 꺼지면 높인다. 화면 설정으로 빼는 것은 필요해지면.
const HUM_LEVEL = 0.003;

export type BellDeviceSettings = {
  /** 연결된 PC 의 토큰 해시(sha256 hex). null 이면 아직 연결한 PC 가 없다 */
  tokenHash: string | null;
  enabled: boolean;
  start: boolean;
  end: boolean;
  /** 0~100 */
  volume: number;
  keepAwake: boolean;
  /** 시작종·끝종 음원 (src/lib/bell-sounds.ts 의 id) */
  startSound: string;
  endSound: string;
  /** 종 하나를 이어서 울리는 횟수(1~5) */
  repeat: number;
  /** "시험으로 울려 보기"를 누른 시각(ms). 장비는 처음 보는 값이면 한 번 울린다 */
  testNonce: number | null;
};

export const BELL_DEVICE_DEFAULTS: BellDeviceSettings = {
  tokenHash: null,
  enabled: false,
  start: true,
  end: true,
  volume: 80,
  keepAwake: true,
  startSound: DEFAULT_BELL_SOUND,
  endSound: DEFAULT_BELL_SOUND,
  repeat: 1,
  testNonce: null,
};

export function parseBellDeviceSettings(raw: string | null | undefined): BellDeviceSettings {
  let v: Partial<Record<keyof BellDeviceSettings, unknown>> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) v = parsed;
  } catch {
    /* 깨진 값은 기본값으로 */
  }
  const d = BELL_DEVICE_DEFAULTS;
  const volume = Number(v.volume);
  return {
    tokenHash: typeof v.tokenHash === "string" && /^[0-9a-f]{64}$/.test(v.tokenHash) ? v.tokenHash : null,
    enabled: typeof v.enabled === "boolean" ? v.enabled : d.enabled,
    start: typeof v.start === "boolean" ? v.start : d.start,
    end: typeof v.end === "boolean" ? v.end : d.end,
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : d.volume,
    keepAwake: typeof v.keepAwake === "boolean" ? v.keepAwake : d.keepAwake,
    startSound: isBellSoundId(v.startSound) ? v.startSound : d.startSound,
    endSound: isBellSoundId(v.endSound) ? v.endSound : d.endSound,
    repeat: cleanBellRepeat(v.repeat ?? d.repeat),
    testNonce: typeof v.testNonce === "number" && Number.isFinite(v.testNonce) ? v.testNonce : null,
  };
}

export type BellDevicePayload = {
  version: string;
  enabled: boolean;
  start: boolean;
  end: boolean;
  volume: number;
  keepAwake: boolean;
  humLevel: number;
  testNonce: number | null;
  /** 음원·반복 횟수·음량이 바뀌면 달라진다 — PC 는 이 값이 바뀌면 WAV 를 다시 받아 간다 */
  soundVersion: string;
  /** "YYYY-MM-DD"(KST) → 그날 울릴 종 */
  days: Record<string, Bell[]>;
};

const kstDate = (ms: number) => new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

// ─── PC 인증 ─────────────────────────────────────────────────────────

const TOKEN_RE = /^Bearer (srmbell_[A-Za-z0-9_-]{20,100})$/;
const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/** 새 토큰 — 원문은 설치 명령에 한 번만 보여 주고 해시만 저장한다 */
export function newBellToken(): { token: string; tokenHash: string } {
  const token = `srmbell_${randomBytes(24).toString("base64url")}`;
  return { token, tokenHash: hashToken(token) };
}

/** Authorization 머리말의 토큰이 연결된 PC 의 것인가 (순수) */
export function bellTokenMatches(settings: BellDeviceSettings, authorization: string | null): boolean {
  const m = TOKEN_RE.exec(authorization ?? "");
  if (!m || !settings.tokenHash) return false;
  return timingSafeEqual(Buffer.from(hashToken(m[1]), "hex"), Buffer.from(settings.tokenHash, "hex"));
}

/** PC 가 받아 두는 WAV 의 버전 — 음원·반복 횟수·음량·절전 방지 세기·합성 코드가 바뀌면 달라진다 */
export function bellSoundVersion(settings: BellDeviceSettings): string {
  return [BELL_SOUNDS_VERSION, settings.startSound, settings.endSound, settings.repeat, settings.volume, HUM_LEVEL].join("|");
}

/** PC 가 받아 가는 종소리 WAV — 고른 음원을 반복 횟수만큼 잇고 음량을 반영한 뒤 앞에 들리지 않는 낮은 소리를 붙인다 */
export function bellWavFor(settings: BellDeviceSettings, kind: BellKind): Uint8Array {
  const id = kind === "start" ? settings.startSound : settings.endSound;
  return wavBytes(renderBell(id, kind, settings.volume / 100, HUM_LEVEL, settings.repeat));
}

/**
 * PC 에 내려 줄 종 설정. PC 가 이미 같은 버전(have)을 갖고 있으면 null.
 * 버전은 설정과 첫 날짜로 만든다 → 설정을 바꾸거나 날이 바뀌면 다시 내려간다.
 */
export function bellPayloadFor(settings: BellDeviceSettings, now: Date, have: string | null): BellDevicePayload | null {
  const first = kstDate(now.getTime());
  const body = {
    enabled: settings.enabled,
    start: settings.start,
    end: settings.end,
    volume: settings.volume,
    keepAwake: settings.keepAwake,
    humLevel: HUM_LEVEL,
    testNonce: settings.testNonce,
    soundVersion: bellSoundVersion(settings),
  };
  const version = createHash("sha256").update(JSON.stringify([body, first])).digest("hex").slice(0, 16);
  if (version === have) return null;
  const days: Record<string, Bell[]> = {};
  for (let i = 0; i < BELL_DAYS; i++) {
    const date = kstDate(now.getTime() + i * 24 * 60 * 60 * 1000);
    days[date] = bellsFor(date);
  }
  return { version, ...body, days };
}

// ─── 장비가 알린 상태 ─────────────────────────────────────────────────

type BellRing = { time: string | null; kind: string | null; no: number | null; at: string; ok: boolean; error: string | null };

export type BellDeviceStatus = {
  /** 서버가 이 PC 의 호출을 마지막으로 받은 시각 (5분 단위로만 갱신) */
  seenAt: string;
  version: string | null;
  lastBell: BellRing | null;
  lastTest: { nonce: number | null; at: string; ok: boolean; error: string | null } | null;
  /** 연결된 소리 장치 이름(윈도우) */
  outputs: string[] | null;
  error: string | null;
};

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const isoTime = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/** PC 가 보낸 종소리 상태를 다듬는다(순수). 모양이 아니면 null */
export function cleanBellStatus(raw: unknown, now: Date): BellDeviceStatus | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const ring = (v: unknown): BellRing | null => {
    if (!v || typeof v !== "object") return null;
    const b = v as Record<string, unknown>;
    const at = isoTime(b.at);
    if (!at) return null;
    return {
      time: text(b.time, 5),
      kind: b.kind === "start" || b.kind === "end" ? b.kind : null,
      no: typeof b.no === "number" ? b.no : null,
      at,
      ok: b.ok === true,
      error: text(b.error, 300),
    };
  };
  const test = ring(r.lastTest);
  const nonce = (r.lastTest as { nonce?: unknown } | null)?.nonce;
  return {
    seenAt: now.toISOString(),
    version: text(r.version, 20),
    lastBell: ring(r.lastBell),
    lastTest: test ? { nonce: typeof nonce === "number" ? nonce : null, at: test.at, ok: test.ok, error: test.error } : null,
    outputs: Array.isArray(r.outputs)
      ? r.outputs.map((o) => text(o, 80)).filter((o): o is string => o !== null).slice(0, 12)
      : null,
    error: text(r.error, 300),
  };
}

const saveSetting = (key: string, value: string) =>
  prisma.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } });

export function parseBellStatus(raw: string | null | undefined): BellDeviceStatus | null {
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" && typeof (v as BellDeviceStatus).seenAt === "string" ? (v as BellDeviceStatus) : null;
  } catch {
    return null;
  }
}

async function loadRows() {
  const rows = await prisma.appSetting.findMany({ where: { key: { in: [BELL_DEVICE_KEY, BELL_STATUS_KEY] } } });
  const value = (key: string) => rows.find((r) => r.key === key)?.value ?? null;
  return { settings: parseBellDeviceSettings(value(BELL_DEVICE_KEY)), status: parseBellStatus(value(BELL_STATUS_KEY)) };
}

/** "살아 있음"을 DB 에 쓰는 최소 간격 — PC 가 1분마다 부르지만 쓰기는 5분에 한 번 */
const SEEN_WRITE_MS = 5 * 60_000;

/**
 * 종소리 PC 의 호출을 인증한다. 토큰이 맞으면 설정을 돌려주고, 마지막 확인 시각을 (5분에 한 번) 적는다.
 * 쿼리는 평소 한 번이다.
 */
export async function authenticateBellDevice(authorization: string | null, now: Date): Promise<BellDeviceSettings | null> {
  const { settings, status } = await loadRows();
  if (!bellTokenMatches(settings, authorization)) return null;
  if (!status || now.getTime() - Date.parse(status.seenAt) > SEEN_WRITE_MS) {
    const next: BellDeviceStatus = { version: null, lastBell: null, lastTest: null, outputs: null, error: null, ...status, seenAt: now.toISOString() };
    await saveSetting(BELL_STATUS_KEY, JSON.stringify(next));
  }
  return settings;
}

/** PC 가 알린 상태(울린 종·시험 재생·오류·소리 장치)를 저장한다 */
export async function recordBellStatus(raw: unknown, now: Date): Promise<void> {
  const status = cleanBellStatus(raw, now);
  if (status) await saveSetting(BELL_STATUS_KEY, JSON.stringify(status));
}

/** 설정을 고쳐 저장한다 (인증·권한은 호출 측 책임) */
export async function updateBellDeviceSettings(
  change: (current: BellDeviceSettings) => BellDeviceSettings,
): Promise<BellDeviceSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: BELL_DEVICE_KEY }, select: { value: true } });
  // 한 번 더 parse 해 값 범위를 맞춘다 (음량 0~100 등)
  const next = parseBellDeviceSettings(JSON.stringify(change(parseBellDeviceSettings(row?.value))));
  await saveSetting(BELL_DEVICE_KEY, JSON.stringify(next));
  return next;
}

/** 새 PC 를 연결할 때 — 예전 PC 가 남긴 상태를 지운다 */
export async function clearBellStatus(): Promise<void> {
  await prisma.appSetting.deleteMany({ where: { key: BELL_STATUS_KEY } });
}

/** 종소리 화면(대시보드)용 — 토큰 해시는 내보내지 않는다 */
export async function loadBellDevice() {
  const { settings, status } = await loadRows();
  const { tokenHash, testNonce, ...rest } = settings;
  void testNonce;
  return {
    settings: { ...rest, connected: tokenHash !== null },
    status,
    /** 읽은 시각(ms) — 화면이 "N분 전"을 서버와 브라우저에서 똑같이 계산하도록 */
    now: Date.now(),
  };
}

export type BellDeviceView = Awaited<ReturnType<typeof loadBellDevice>>["settings"];
