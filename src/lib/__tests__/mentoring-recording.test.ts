import { describe, expect, it } from "vitest";

import {
  canAccessRecording,
  cleanTranscript,
  formatClock,
  groupTakes,
  mergeDraft,
  parseByteRange,
  parseRecordingDraft,
  shouldRotateSegment,
  MAX_SEGMENT_BYTES,
  ROTATE_AT_BYTES,
  SEGMENT_MS,
} from "../mentoring-recording";

describe("canAccessRecording", () => {
  const mentorId = "mentor-1";
  it("원장·총괄·담당 멘토·녹음한 본인만 듣는다", () => {
    expect(canAccessRecording({ id: "x", role: "DIRECTOR" }, mentorId)).toBe(true);
    expect(canAccessRecording({ id: "x", role: "SUPER_ADMIN" }, mentorId)).toBe(true);
    expect(canAccessRecording({ id: "x", role: "HEAD_MENTOR" }, mentorId)).toBe(true);
    expect(canAccessRecording({ id: mentorId, role: "MENTOR" }, mentorId)).toBe(true);
    expect(canAccessRecording({ id: "staff-2", role: "STAFF" }, mentorId, "staff-2")).toBe(true);
  });
  it("다른 멘토·직원은 못 듣는다", () => {
    expect(canAccessRecording({ id: "mentor-2", role: "MENTOR" }, mentorId, "mentor-1")).toBe(false);
    expect(canAccessRecording({ id: "staff-2", role: "STAFF" }, mentorId)).toBe(false);
    expect(canAccessRecording({ id: "c", role: "CONSULTANT" }, mentorId)).toBe(false);
  });
});

describe("cleanTranscript", () => {
  it("무음에서 지어낸 한마디를 뺀다 (실측: 무음 20초 → '감사합니다.')", () => {
    expect(cleanTranscript([{ text: " 감사합니다.", no_speech_prob: 0.032, avg_logprob: -0.531 }])).toBe("");
  });
  it("실제 말은 남긴다", () => {
    expect(
      cleanTranscript([
        { text: " 오늘 멘토링에서는 수학 미적분 진도를 점검했습니다.", no_speech_prob: 0, avg_logprob: -0.093 },
        { text: " 네, 감사합니다.", no_speech_prob: 0.01, avg_logprob: -0.2 },
        { text: " 시청해주셔서 감사합니다.", no_speech_prob: 0.01, avg_logprob: -0.1 },
        { text: " 웅얼", no_speech_prob: 0.9, avg_logprob: -0.1 },
      ]),
    ).toBe("오늘 멘토링에서는 수학 미적분 진도를 점검했습니다. 네, 감사합니다.");
  });
});

describe("shouldRotateSegment", () => {
  it("3분이 되거나 파일이 커지면 구간을 넘긴다", () => {
    expect(shouldRotateSegment(SEGMENT_MS - 1, 0)).toBe(false);
    expect(shouldRotateSegment(SEGMENT_MS, 0)).toBe(true);
    expect(shouldRotateSegment(1000, ROTATE_AT_BYTES)).toBe(true);
    expect(ROTATE_AT_BYTES).toBeLessThan(MAX_SEGMENT_BYTES);
    expect(MAX_SEGMENT_BYTES).toBeLessThan(4.5 * 1024 * 1024);
  });
});

describe("groupTakes", () => {
  const row = (takeId: string, seq: number, minute: number, transcript: string | null = "말") => ({
    id: `${takeId}-${seq}`,
    takeId,
    seq,
    durationSec: 180,
    transcript,
    recordedById: "m1",
    recordedByName: "김멘토",
    createdAt: new Date(Date.UTC(2026, 11, 5, 5, minute)),
  });
  it("녹음별로 묶고 구간 순서·시작 시각을 맞춘다", () => {
    const takes = groupTakes([row("a", 1, 3), row("b", 0, 30), row("a", 0, 0), row("a", 2, 6, null)]);
    expect(takes.map((t) => t.takeId)).toEqual(["b", "a"]);
    const a = takes[1];
    expect(a.segments.map((s) => [s.seq, s.offsetSec])).toEqual([[0, 0], [1, 180], [2, 360]]);
    expect(a.durationSec).toBe(540);
    expect(a.startedAt.getUTCMinutes()).toBe(0);
    expect(a.segments[2].transcript).toBeNull();
  });
});

describe("mergeDraft", () => {
  it("빈 칸은 채우고, 적어 둔 칸은 지우지 않고 덧붙인다", () => {
    const current = { content: "멘토 메모", improvements: "", weaknesses: " ", nextGoals: "", notes: "학부모 안내" };
    const merged = mergeDraft(current, {
      content: "- 미적분 점검함",
      improvements: "- 계산 실수 줄어듦",
      weaknesses: "",
      nextGoals: "- 기출 30문제",
    });
    expect(merged.content).toBe("멘토 메모\n\n- 미적분 점검함");
    expect(merged.improvements).toBe("- 계산 실수 줄어듦");
    expect(merged.weaknesses).toBe(" ");
    expect(merged.nextGoals).toBe("- 기출 30문제");
    expect(merged.notes).toBe("학부모 안내");
  });
});

describe("parseRecordingDraft", () => {
  it("코드 블록·빠진 칸·문자열 아닌 값을 견딘다", () => {
    const draft = parseRecordingDraft('```json\n{"content":" - 진도 점검함 ","improvements":null,"nextGoals":["x"]}\n```');
    expect(draft).toEqual({ content: "- 진도 점검함", improvements: "", weaknesses: "", nextGoals: "" });
  });
});

describe("formatClock", () => {
  it("분:초, 한 시간이 넘으면 시:분:초", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(185)).toBe("3:05");
    expect(formatClock(3725)).toBe("1:02:05");
  });
});

describe("parseByteRange", () => {
  it("범위 요청을 읽는다", () => {
    expect(parseByteRange(null, 1000)).toBeNull();
    expect(parseByteRange("bytes=0-1", 1000)).toEqual({ start: 0, end: 1 });
    expect(parseByteRange("bytes=500-", 1000)).toEqual({ start: 500, end: 999 });
    expect(parseByteRange("bytes=-200", 1000)).toEqual({ start: 800, end: 999 });
    expect(parseByteRange("bytes=0-99999", 1000)).toEqual({ start: 0, end: 999 });
    expect(parseByteRange("bytes=1000-", 1000)).toBe("invalid");
    expect(parseByteRange("bytes=9-3", 1000)).toBe("invalid");
    expect(parseByteRange("items=0-1", 1000)).toBeNull();
  });
});
