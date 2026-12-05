import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  bellPayloadFor,
  bellTokenMatches,
  bellWavFor,
  cleanBellStatus,
  newBellToken,
  parseBellDeviceSettings,
} from "@/lib/bell-device";

const now = new Date("2026-12-07T05:00:00Z"); // 12/7(월) 14:00 KST
const settings = (patch: object = {}) =>
  parseBellDeviceSettings(
    JSON.stringify({ tokenHash: null, enabled: true, start: true, end: true, volume: 70, keepAwake: true, testNonce: null, ...patch }),
  );

describe("PC 에 내려 주는 종 설정", () => {
  it("오늘부터 여드레치 종 시각을 준다", () => {
    const p = bellPayloadFor(settings(), now, null)!;
    expect(p.enabled).toBe(true);
    expect(p.volume).toBe(70);
    expect(Object.keys(p.days)).toEqual([
      "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14",
    ]);
    expect(p.days["2026-12-07"][0]).toEqual({ minute: 960, time: "16:00", kind: "start", no: 1 }); // 학기 중 평일
    expect(p.days["2026-12-12"][0]).toMatchObject({ time: "09:00" }); // 토요일은 방학표
  });

  it("PC 가 같은 버전을 갖고 있으면 다시 보내지 않고, 설정이나 날짜가 바뀌면 보낸다", () => {
    const p = bellPayloadFor(settings(), now, null)!;
    expect(bellPayloadFor(settings(), now, p.version)).toBeNull();
    expect(bellPayloadFor(settings({ volume: 50 }), now, p.version)).not.toBeNull();
    expect(bellPayloadFor(settings({ testNonce: 123 }), now, p.version)).toMatchObject({ testNonce: 123 });
    expect(bellPayloadFor(settings({ enabled: false }), now, p.version)).toMatchObject({ enabled: false });
    expect(bellPayloadFor(settings(), new Date("2026-12-07T15:00:00Z"), p.version)).not.toBeNull(); // KST 자정
  });

  it("음원이나 음량을 바꾸면 soundVersion 이 달라져 PC 가 WAV 를 다시 받는다", () => {
    const base = bellPayloadFor(settings(), now, null)!;
    expect(bellPayloadFor(settings({ startSound: "harp" }), now, null)!.soundVersion).not.toBe(base.soundVersion);
    expect(bellPayloadFor(settings({ volume: 40 }), now, null)!.soundVersion).not.toBe(base.soundVersion);
    expect(bellPayloadFor(settings({ repeat: 2 }), now, null)!.soundVersion).not.toBe(base.soundVersion);
    expect(bellPayloadFor(settings({ enabled: false }), now, null)!.soundVersion).toBe(base.soundVersion);
    expect(parseBellDeviceSettings(JSON.stringify({ startSound: "없는 음원" }))).toMatchObject({ startSound: "school", endSound: "school" });
    // 반복 횟수: 예전에 저장한 값(없음)은 1, 범위 밖은 1~5 로
    expect(settings().repeat).toBe(1);
    expect([settings({ repeat: 3 }).repeat, settings({ repeat: 99 }).repeat, settings({ repeat: "x" }).repeat]).toEqual([3, 5, 1]);
  });

  it("PC 가 받아 가는 WAV 는 고른 음원으로 만든다", () => {
    const a = bellWavFor(settings({ startSound: "harp", endSound: "bowl" }), "start");
    const b = bellWavFor(settings({ startSound: "school", endSound: "bowl" }), "start");
    expect(String.fromCharCode(...a.slice(0, 4))).toBe("RIFF");
    expect(a.length).not.toBe(b.length);
    expect(bellWavFor(settings({ endSound: "bowl" }), "end").length).toBeGreaterThan(100_000);
    // 반복하면 그만큼 긴 WAV 를 받아 간다
    expect(bellWavFor(settings({ repeat: 2 }), "start").length).toBeGreaterThan(bellWavFor(settings(), "start").length * 1.5);
  });

  it("깨진 설정은 기본값으로 읽는다", () => {
    expect(parseBellDeviceSettings("not-json")).toMatchObject({ tokenHash: null, enabled: false, volume: 80 });
    expect(parseBellDeviceSettings(JSON.stringify({ volume: 999, enabled: "yes", tokenHash: "짧음" }))).toMatchObject({
      volume: 100,
      enabled: false,
      tokenHash: null,
    });
  });
});

describe("PC 인증", () => {
  it("발급한 토큰만 통과한다", () => {
    const { token, tokenHash } = newBellToken();
    const s = settings({ tokenHash });
    expect(token).toMatch(/^srmbell_[A-Za-z0-9_-]{20,}$/);
    expect(bellTokenMatches(s, `Bearer ${token}`)).toBe(true);
    expect(bellTokenMatches(s, `Bearer ${newBellToken().token}`)).toBe(false);
    expect(bellTokenMatches(s, token)).toBe(false); // Bearer 없음
    expect(bellTokenMatches(s, null)).toBe(false);
    expect(bellTokenMatches(settings(), `Bearer ${token}`)).toBe(false); // 연결한 PC 가 없음
    expect(bellTokenMatches(s, "Bearer srmag_다른종류의토큰")).toBe(false);
  });
});

describe("PC 가 알린 종소리 상태", () => {
  it("필요한 것만 추리고 길이를 자른다", () => {
    const s = cleanBellStatus(
      {
        version: "1.0.0",
        lastBell: { key: "x", time: "16:00", kind: "start", no: 1, at: "2026-12-07T07:00:00.000Z", ok: true, error: null },
        lastTest: { nonce: 123, at: "2026-12-07T05:01:00.000Z", ok: false, error: "x".repeat(500) },
        outputs: ["스피커(JBL Flip 5 Stereo)", 5, ""],
        junk: "버림",
      },
      now,
    )!;
    expect(s).toMatchObject({ seenAt: now.toISOString(), version: "1.0.0", outputs: ["스피커(JBL Flip 5 Stereo)"] });
    expect(s.lastBell).toMatchObject({ time: "16:00", kind: "start", ok: true });
    expect(s.lastTest).toMatchObject({ nonce: 123, ok: false });
    expect(s.lastTest!.error).toHaveLength(300);
    expect(s).not.toHaveProperty("junk");
  });

  it("모양이 아니면 null", () => {
    expect(cleanBellStatus("문자열", now)).toBeNull();
    expect(cleanBellStatus(null, now)).toBeNull();
  });
});
