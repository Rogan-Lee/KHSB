import { describe, expect, it } from "vitest";
import { inquirySystemPrompt, parseInquiryAiSettings, parseInquiryDraft } from "@/lib/inquiry-reply";

const GUIDE = `운영 시간: 평일 08:00~24:00, 주말 09:00~22:00
준비물: 개인 필기구와 교재. 플래너는 드립니다.`;
const answer = (o: object) => JSON.stringify(o);

describe("inquiry reply", () => {
  it("설정이 없거나 깨져 있으면 모두 꺼진 것으로 본다", () => {
    expect(parseInquiryAiSettings(null)).toEqual({ enabled: false, autoReply: false, guide: "" });
    expect(parseInquiryAiSettings("{")).toEqual({ enabled: false, autoReply: false, guide: "" });
    expect(parseInquiryAiSettings(answer({ enabled: true, autoReply: "yes", guide: "a" }))).toEqual({
      enabled: true,
      autoReply: false,
      guide: "a",
    });
  });

  it("근거 문장이 시설 안내에 있으면 자동 답장", () => {
    const raw = answer({ reply: "주말은 09:00부터 22:00까지 열어요.", auto: true, evidence: "주말  09:00~22:00" });
    expect(parseInquiryDraft(raw, "주말에는 몇 시까지 하나요?", GUIDE)).toEqual({
      reply: "주말은 09:00부터 22:00까지 열어요.",
      auto: true,
    });
  });

  it("근거가 안내에 없으면 초안으로만", () => {
    const made = answer({ reply: "수강료는 월 50만 원이에요.", auto: true, evidence: "수강료는 월 50만 원" });
    expect(parseInquiryDraft(made, "수강료가 얼마인가요?", GUIDE)?.auto).toBe(false);
    // 근거 문장은 맞아도 답변에 안내에 없는 숫자가 있으면 내보내지 않는다
    const wrong = answer({ reply: "주말은 23시까지 열어요.", auto: true, evidence: "주말 09:00~22:00" });
    expect(parseInquiryDraft(wrong, "주말에는 몇 시까지 하나요?", GUIDE)?.auto).toBe(false);
    const none = answer({ reply: "주말도 열어요.", auto: true, evidence: null });
    expect(parseInquiryDraft(none, "주말에도 하나요?", GUIDE)?.auto).toBe(false);
  });

  it("운영진이 봐야 하는 문의·긴 글·가려진 연락처는 자동 답장하지 않는다", () => {
    const ok = { auto: true, evidence: "평일 08:00~24:00" };
    const raw = answer({ reply: "평일은 24:00까지예요.", ...ok });
    expect(parseInquiryDraft(raw, "오늘 병원 때문에 결석하는데 몇 시까지 하나요?", GUIDE)?.auto).toBe(false);
    expect(parseInquiryDraft(raw, `몇 시까지 하나요? ${"가".repeat(200)}`, GUIDE)?.auto).toBe(false);
    const masked = answer({ reply: "[전화번호]로 연락 주세요.", ...ok });
    expect(parseInquiryDraft(masked, "몇 시까지 하나요?", GUIDE)?.auto).toBe(false);
  });

  it("답변이 없거나 JSON 이 아니면 null", () => {
    expect(parseInquiryDraft(answer({ reply: " ", auto: false }), "질문", GUIDE)).toBeNull();
    expect(parseInquiryDraft("답변입니다", "질문", GUIDE)).toBeNull();
  });

  it("프롬프트에 시설 안내와 채널별 말투가 들어간다", () => {
    expect(inquirySystemPrompt("WAITLIST", GUIDE)).toContain("안녕하세요, 강한선배입니다.");
    expect(inquirySystemPrompt("FAMILY_CHAT", GUIDE)).toContain("플래너는 드립니다");
    expect(inquirySystemPrompt("FAMILY_CHAT", " ")).toContain("아직 적힌 내용이 없다");
  });
});
