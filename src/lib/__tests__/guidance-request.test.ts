import { describe, expect, it } from "vitest";

import {
  buildParentReplyText,
  channelLabel,
  cleanPastedMessage,
  guessStudentId,
  isGuidanceRequest,
  isReplyDue,
  isResultDue,
} from "@/lib/guidance-request";

describe("붙여 넣은 글 정리", () => {
  it("PC 카카오톡의 줄마다 붙는 [이름] [시각] 머리말만 떼고 본문은 그대로 둔다", () => {
    expect(cleanPastedMessage("[민준맘] [오후 3:02] 선생님 안녕하세요\r\n[민준맘] [오전 11:15] 폰 좀 덜 보게 해 주세요 ")).toBe(
      "선생님 안녕하세요\n폰 좀 덜 보게 해 주세요",
    );
    expect(cleanPastedMessage("  [학습] 수학을 더 시켜 주세요  ")).toBe("[학습] 수학을 더 시켜 주세요");
  });
});

describe("학생 짐작", () => {
  const students = [
    { id: "a", name: "김민준" },
    { id: "b", name: "이민준" },
    { id: "c", name: "박서연" },
  ];
  it("이름이 나온 학생이 한 명일 때만 고른다 — 성까지 적힌 이름이 먼저", () => {
    expect(guessStudentId("김민준 어머니입니다. 폰 좀 덜 보게 해 주세요", students)).toBe("a");
    expect(guessStudentId("서연이가 요즘 수학을 안 해요", students)).toBe("c");
    expect(guessStudentId("민준이가 요즘 수학을 안 해요", students)).toBeNull();
    expect(guessStudentId("요즘 수학을 안 해요", students)).toBeNull();
  });
});

describe("결과 남길 때", () => {
  const now = Date.parse("2026-12-10T00:00:00Z");
  const base = { sentAt: "2026-12-06T00:00:00Z", request: {}, result: null };
  it("학부모 요청으로 보낸 지 3일이 지났고 결과가 없을 때만", () => {
    expect(isResultDue(base, now)).toBe(true);
    expect(isResultDue({ ...base, sentAt: "2026-12-08T00:00:00Z" }, now)).toBe(false);
    expect(isResultDue({ ...base, result: { note: "잘해요" } }, now)).toBe(false);
    expect(isResultDue({ ...base, request: null }, now)).toBe(false);
  });
});

describe("답장 보낼 때", () => {
  const t = (iso: string) => new Date(iso);
  const base = { parentInApp: false, sentAt: t("2026-12-05T07:00:00Z"), ackedAt: null, resultAt: null, replySentAt: null };
  it("앱을 쓰지 않는 학부모에게 아직 알리지 않은 내용이 있을 때만", () => {
    expect(isReplyDue(base)).toBe(true);
    expect(isReplyDue({ ...base, parentInApp: true })).toBe(false);
    expect(isReplyDue({ ...base, sentAt: null })).toBe(false);
    const replied = { ...base, replySentAt: t("2026-12-05T08:00:00Z") };
    expect(isReplyDue(replied)).toBe(false);
    // 답장 뒤에 학생이 확인했거나 결과가 생기면 다시 보낸다
    expect(isReplyDue({ ...replied, ackedAt: t("2026-12-05T09:00:00Z") })).toBe(true);
    expect(isReplyDue({ ...replied, ackedAt: t("2026-12-05T07:30:00Z") })).toBe(false);
    expect(isReplyDue({ ...replied, resultAt: t("2026-12-08T09:00:00Z") })).toBe(true);
  });
});

describe("학부모 답장 글", () => {
  const input = {
    facilityName: "강한선배",
    studentName: "김민준",
    content: "자습 시간에는 휴대폰을 보관함에 넣어 둬요.",
    sentAt: new Date("2026-12-05T07:40:00Z"),
    ackedAt: null,
    resultNote: null,
  };
  it("전달한 문장과 시각(한국 시간)을 적고, 학생 확인·결과는 있을 때만 적는다", () => {
    expect(buildParentReplyText(input)).toBe(
      [
        "안녕하세요, 강한선배입니다.",
        "요청하신 내용을 12월 5일 오후 4:40에 김민준 학생에게 아래와 같이 전달했습니다.",
        "",
        '"자습 시간에는 휴대폰을 보관함에 넣어 둬요."',
        "",
        "학생이 확인하면 다시 알려 드리겠습니다.",
      ].join("\n"),
    );
    const done = buildParentReplyText({
      ...input,
      ackedAt: new Date("2026-12-05T08:02:00Z"),
      resultNote: "이번 주는 매일 보관함에 넣었어요.",
    });
    expect(done).toContain("김민준 학생은 12월 5일 오후 5:02에 확인했습니다.");
    expect(done).toContain("이후 경과: 이번 주는 매일 보관함에 넣었어요.");
  });

  it("자정·정오와 날짜가 넘어가는 시각도 한국 시간으로 적는다", () => {
    const at = (iso: string) => buildParentReplyText({ ...input, sentAt: new Date(iso) }).split("\n")[1];
    expect(at("2026-12-05T15:00:00Z")).toContain("12월 6일 오전 12:00에");
    expect(at("2026-12-05T03:05:00Z")).toContain("12월 5일 오후 12:05에");
    expect(at("2026-12-31T16:30:00Z")).toContain("1월 1일 오전 1:30에");
  });
});

describe("머리말·경로", () => {
  it("지도 요청 머리말과 받은 경로 이름", () => {
    expect(isGuidanceRequest("[지도 요청] 폰 좀 덜 보게 해 주세요")).toBe(true);
    expect(isGuidanceRequest("[학습] 수학 더 시켜 주세요")).toBe(false);
    expect(channelLabel("KAKAO")).toBe("카카오톡");
    expect(channelLabel(null)).toBeNull();
    expect(channelLabel("toString")).toBeNull();
  });
});
