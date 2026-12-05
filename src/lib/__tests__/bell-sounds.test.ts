import { describe, expect, it } from "vitest";

import {
  BELL_PREROLL_SECONDS,
  BELL_SAMPLE_RATE,
  BELL_SOUNDS,
  bellSound,
  isBellSoundId,
  pitchHz,
  renderBell,
  wavBytes,
} from "@/lib/bell-sounds";

const peak = (xs: Float32Array, from = 0, to = xs.length) => {
  let m = 0;
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(xs[i]));
  return m;
};

describe("종소리 음원", () => {
  it("음이름을 주파수로 바꾼다", () => {
    expect(pitchHz("A4")).toBeCloseTo(440, 5);
    expect(pitchHz("C5")).toBeCloseTo(523.25, 1);
    expect(pitchHz("D#5")).toBeCloseTo(622.25, 1);
    expect(() => pitchHz("H2")).toThrow();
  });

  it("음원마다 이름·설명이 있고 id 가 겹치지 않는다", () => {
    expect(BELL_SOUNDS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(BELL_SOUNDS.map((s) => s.id)).size).toBe(BELL_SOUNDS.length);
    for (const s of BELL_SOUNDS) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.description.length).toBeGreaterThan(0);
    }
    expect(bellSound("없는 것").id).toBe("school");
    expect(isBellSoundId("harp")).toBe(true);
    expect(isBellSoundId("없는 것")).toBe(false);
  });

  it.each(BELL_SOUNDS.flatMap((s) => [[s.id, "start"] as const, [s.id, "end"] as const]))(
    "%s %s: 길이·크기가 알맞고 찢어지지 않으며 조용히 시작하고 끝난다",
    (id, kind) => {
      const pcm = renderBell(id, kind, 1, 0.003);
      const lead = BELL_PREROLL_SECONDS * BELL_SAMPLE_RATE;
      const melodySeconds = (pcm.length - lead) / BELL_SAMPLE_RATE;
      expect(melodySeconds).toBeGreaterThan(1.5);
      expect(melodySeconds).toBeLessThan(9); // 종이 너무 길면 수업을 방해한다
      expect(peak(pcm, 0, lead - 10)).toBeLessThan(0.004); // 앞은 들리지 않는 낮은 소리뿐
      expect(peak(pcm, lead)).toBeGreaterThan(0.7); // 음원끼리 크기가 비슷하다
      expect(peak(pcm, lead)).toBeLessThanOrEqual(0.81);
      expect(Math.abs(pcm[lead])).toBeLessThan(0.02); // 딱 하고 튀지 않는다
      expect(peak(pcm, pcm.length - 20)).toBeLessThan(0.02);
      expect(pcm.every((v) => Number.isFinite(v))).toBe(true);
    },
  );

  it("음량은 가락에만 곱한다(0 이면 가락 없음), 시작종과 끝종은 다르다", () => {
    const lead = BELL_PREROLL_SECONDS * BELL_SAMPLE_RATE;
    expect(peak(renderBell("soft", "start", 0, 0))).toBe(0);
    expect(peak(renderBell("soft", "start", 0.5, 0), lead)).toBeCloseTo(0.4, 2);
    for (const s of BELL_SOUNDS) {
      const a = renderBell(s.id, "start");
      const b = renderBell(s.id, "end");
      expect(a.length !== b.length || a.some((v, i) => v !== b[i])).toBe(true);
    }
  });

  it("WAV 는 16비트 모노다", () => {
    const pcm = renderBell("school", "start", 0.8, 0.003);
    const wav = wavBytes(pcm);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(BELL_SAMPLE_RATE);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(pcm.length * 2);
    expect(wav.length).toBe(44 + pcm.length * 2);
  });
});
