import { describe, expect, it } from "vitest";

import { groupNotesByStudent, isSentToMe, isUnconfirmed, parseRecipients } from "@/lib/handover-list";

const ME = "me";
const handover = (over: Partial<Parameters<typeof isUnconfirmed>[0]> = {}) => ({
  authorId: "other",
  recipientId: null,
  reads: [],
  ...over,
});

describe("isUnconfirmed", () => {
  it("다른 사람 글은 내가 확인을 누르기 전까지 미확인 — 열어 보기만 한 것도 미확인", () => {
    expect(isUnconfirmed(handover(), ME)).toBe(true);
    expect(isUnconfirmed(handover({ reads: [{ userId: ME, confirmedAt: null }] }), ME)).toBe(true);
    expect(isUnconfirmed(handover({ reads: [{ userId: "other2", confirmedAt: new Date() }] }), ME)).toBe(true);
    expect(isUnconfirmed(handover({ reads: [{ userId: ME, confirmedAt: new Date() }] }), ME)).toBe(false);
  });

  it("내가 쓴 글은 세지 않는다", () => {
    expect(isUnconfirmed(handover({ authorId: ME }), ME)).toBe(false);
  });
});

describe("isSentToMe", () => {
  it("받는 사람이 JSON 배열이든 옛 방식의 값 하나든 나를 찾는다", () => {
    expect(parseRecipients('["a","me"]')).toEqual(["a", "me"]);
    expect(parseRecipients("me")).toEqual(["me"]);
    expect(parseRecipients(null)).toEqual([]);
    expect(isSentToMe(handover({ recipientId: '["a","me"]' }), ME)).toBe(true);
    expect(isSentToMe(handover({ recipientId: "me" }), ME)).toBe(true);
    expect(isSentToMe(handover({ recipientId: '["a"]' }), ME)).toBe(false);
    expect(isSentToMe(handover(), ME)).toBe(false);
  });
});

describe("groupNotesByStudent", () => {
  it("최신순 그대로 학생별로 묶는다 — 최근 메모가 있는 학생이 먼저", () => {
    const note = (id: string, studentId: string | null, studentName: string) => ({ id, studentId, studentName });
    const groups = groupNotesByStudent([
      note("1", "s1", "김민수"),
      note("2", "s2", "이서연"),
      note("3", "s1", "김민수"),
      note("4", null, "직접 입력"),
      note("5", "s3", "김민수"), // 이름이 같은 다른 학생은 따로
      note("6", null, "직접 입력"),
    ]);
    expect(groups.map((g) => g.map((n) => n.id))).toEqual([["1", "3"], ["2"], ["4", "6"], ["5"]]);
  });
});
