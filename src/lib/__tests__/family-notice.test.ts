import { describe, expect, it } from "vitest";

import { familyNoticeCard, familyNoticeText } from "@/lib/family-notice";

describe("familyNoticeText", () => {
  it("lays a notice out as title, body and item lines, dropping empty items", () => {
    expect(
      familyNoticeText({
        title: "쪽잠 거절",
        body: "김학생 학생의 쪽잠 신청을 거절했습니다.",
        rows: [
          ["시간", "16:00부터 20분"],
          ["사유", " 오늘 이미\n한 번 사용 "],
          ["메모", null],
        ],
      }),
    ).toBe("[쪽잠 거절]\n\n김학생 학생의 쪽잠 신청을 거절했습니다.\n\n▪ 시간: 16:00부터 20분\n▪ 사유: 오늘 이미 한 번 사용");
    expect(familyNoticeText({ title: "입실 안내", body: "본문" })).toBe("[입실 안내]\n\n본문");
  });
});

describe("familyNoticeCard", () => {
  it("reads attendance back as a compact card without a button", () => {
    const text = familyNoticeText({ title: "입실 안내", body: "김학생 학생이 입실했습니다.", rows: [["시각", "13:02"]] });
    expect(familyNoticeCard(text, true)).toEqual({
      layout: "compact",
      icon: "enter",
      title: "입실 안내",
      body: "김학생 학생이 입실했습니다.",
      rows: [{ label: "시각", value: "13:02" }],
      action: null,
    });
  });

  it("reads items back as rows and offers the button to parents only", () => {
    const text = familyNoticeText({
      title: "벌점 안내",
      body: "김학생 학생에게 벌점을 부여했습니다.",
      rows: [
        ["점수", "1점"],
        ["사유", "지각: 10분"],
      ],
    });
    const card = familyNoticeCard(text, true);
    expect(card).toMatchObject({
      layout: "banner",
      icon: "demerit",
      rows: [
        { label: "점수", value: "1점" },
        { label: "사유", value: "지각: 10분" },
      ],
      action: { url: "/(parent)/(tabs)/growth?section=merits" },
    });
    expect(familyNoticeCard(text, false)?.action).toBeNull();
  });

  it("keeps a two-line body and tells approvals from refusals", () => {
    const report = familyNoticeText({ title: "멘토링 리포트", body: "보냈습니다.\n리포트 탭에서 확인하실 수 있습니다." });
    expect(familyNoticeCard(report, true)).toMatchObject({ icon: "report", body: "보냈습니다.\n리포트 탭에서 확인하실 수 있습니다.", rows: [] });
    expect(familyNoticeCard("[영단어 시험 연기 승인]\n\n본문\n\n▪ 기간: 12/7(월)", true)).toMatchObject({ icon: "approved" });
    expect(familyNoticeCard("[모의고사 반려]\n\n본문", true)).toMatchObject({ icon: "rejected", action: { url: "/(parent)/exams" } });
  });

  it("leaves text it does not recognise as plain text", () => {
    expect(familyNoticeCard("김학생 학생이 16:33에 입실했습니다.", true)).toBeNull();
    expect(familyNoticeCard("[모르는 제목]\n\n본문", true)).toBeNull();
  });
});
