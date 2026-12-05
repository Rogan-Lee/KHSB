import { describe, expect, it } from "vitest";
import {
  aiReplier,
  DEFAULT_AI_NAME,
  inquirySystemPrompt,
  parseInquiryAiSettings,
  parseInquiryDraft,
  parseReplier,
} from "@/lib/inquiry-reply";

const GUIDE = `운영 시간: 평일 08:00~24:00, 주말 09:00~22:00
준비물: 개인 필기구와 교재. 플래너는 드립니다.`;
const answer = (o: object) => JSON.stringify(o);
const off = { enabled: false, autoReply: false, name: DEFAULT_AI_NAME, guide: "" };

describe("inquiry reply", () => {
  it("설정이 없거나 깨져 있으면 모두 꺼진 것으로 보고, 이름이 비면 기본 이름을 쓴다", () => {
    expect(parseInquiryAiSettings(null)).toEqual(off);
    expect(parseInquiryAiSettings("{")).toEqual(off);
    expect(parseInquiryAiSettings(answer({ enabled: true, autoReply: "yes", name: " ", guide: "a" }))).toEqual({
      enabled: true,
      autoReply: false,
      name: DEFAULT_AI_NAME,
      guide: "a",
    });
    expect(parseInquiryAiSettings(answer({ name: " 강한봇 " })).name).toBe("강한봇");
  });

  it("근거 문장이 참고 문서에 있으면 그대로 보낸다", () => {
    const raw = answer({ type: "answer", reply: "주말은 09:00부터 22:00까지 열어요.", evidence: "주말  09:00~22:00" });
    expect(parseInquiryDraft(raw, "주말에는 몇 시까지 하나요?", GUIDE)).toEqual({
      reply: "주말은 09:00부터 22:00까지 열어요.",
      auto: true,
      handoff: false,
      evidence: "주말09:00~22:00",
    });
  });

  it("근거가 문서에 없으면 보내지 않고 운영진에게 넘긴다", () => {
    const made = answer({ type: "answer", reply: "수강료는 월 50만 원이에요.", evidence: "수강료는 월 50만 원" });
    expect(parseInquiryDraft(made, "수강료가 얼마인가요?", GUIDE)).toMatchObject({ auto: false, handoff: true });
    // 근거 문장은 맞아도 답변에 문서에 없는 숫자가 있으면 내보내지 않는다
    const wrong = answer({ type: "answer", reply: "주말은 23시까지 열어요.", evidence: "주말 09:00~22:00" });
    expect(parseInquiryDraft(wrong, "주말에는 몇 시까지 하나요?", GUIDE)).toMatchObject({ auto: false, handoff: true });
    const none = answer({ type: "answer", reply: "주말도 열어요.", evidence: null });
    expect(parseInquiryDraft(none, "주말에도 하나요?", GUIDE)?.auto).toBe(false);
  });

  it("운영진이 봐야 하는 문의·긴 글·가려진 연락처는 그대로 보내지 않는다", () => {
    const ok = { type: "answer", evidence: "평일 08:00~24:00" };
    const raw = answer({ reply: "평일은 24:00까지예요.", ...ok });
    expect(parseInquiryDraft(raw, "오늘 병원 때문에 결석하는데 몇 시까지 하나요?", GUIDE)?.auto).toBe(false);
    expect(parseInquiryDraft(raw, `몇 시까지 하나요? ${"가".repeat(200)}`, GUIDE)?.auto).toBe(false);
    const masked = answer({ reply: "[전화번호]로 연락 주세요.", ...ok });
    expect(parseInquiryDraft(masked, "몇 시까지 하나요?", GUIDE)?.auto).toBe(false);
  });

  it("운영진이 답할 문의는 초안과 함께 넘기고, 답이 필요 없는 글·깨진 응답은 null", () => {
    const handoff = answer({ type: "handoff", reply: "확인 후 안내드리겠습니다.", evidence: null });
    expect(parseInquiryDraft(handoff, "오늘 몇 시에 입실했나요?", GUIDE)).toEqual({
      reply: "확인 후 안내드리겠습니다.",
      auto: false,
      handoff: true,
      evidence: "",
    });
    expect(parseInquiryDraft(answer({ type: "none", reply: "" }), "네 감사합니다", GUIDE)).toBeNull();
    expect(parseInquiryDraft(answer({ reply: "답", auto: true }), "질문", GUIDE)).toBeNull();
    expect(parseInquiryDraft("답변입니다", "질문", GUIDE)).toBeNull();
  });

  it("캐릭터가 답한 답장은 이름을 바꿔도 구분된다", () => {
    expect(parseReplier(aiReplier("강한이 · AI"))).toEqual({ ai: true, name: "강한이 · AI" });
    expect(parseReplier("김멘토")).toEqual({ ai: false, name: "김멘토" });
    expect(parseReplier(null)).toEqual({ ai: false, name: "운영진" });
  });

  it("프롬프트에 참고 문서와 채널별 말투가 들어간다", () => {
    expect(inquirySystemPrompt("WAITLIST", GUIDE)).toContain("안녕하세요, 강한선배입니다.");
    expect(inquirySystemPrompt("FAMILY_CHAT", GUIDE)).toContain("플래너는 드립니다");
    expect(inquirySystemPrompt("FAMILY_CHAT", " ")).toContain("관련된 문서가 없다");
  });
});
