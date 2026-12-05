// 문의 답변 자동화 — 원장님이 적어 둔 "시설 안내"를 근거로 AI 가 답변 초안을 쓴다.
// 안내에 답이 그대로 있는 단순 질문은 바로 답장한다(자동 답장을 켰을 때만).
// 여기는 순수 함수만 둔다 — 클라이언트 컴포넌트에서도 import 한다. AI 호출은 inquiry-reply-ai.ts.

export const INQUIRY_AI_KEY = "inquiry.ai";
/** 자동 답장에 붙는 보낸 사람 이름 — 가족 톡방 말풍선·학부모 문의 답장에 그대로 보인다 */
export const AI_SENDER_NAME = "AI 안내";
export const INQUIRY_GUIDE_MAX_LEN = 8000;
export const INQUIRY_REPLY_MAX_LEN = 1000;
/** 이보다 긴 글은 단순 질문으로 보지 않는다 */
const AUTO_QUESTION_MAX_LEN = 200;
const EVIDENCE_MIN_LEN = 6;

export type InquiryChannel = "FAMILY_CHAT" | "PARENT_INQUIRY" | "WAITLIST";

export type InquiryAiSettings = {
  /** 꺼져 있으면 문의 글을 AI 로 보내지 않는다 (초안·자동 답장 모두) */
  enabled: boolean;
  /** 시설 안내에 답이 있는 단순 질문에 바로 답장 */
  autoReply: boolean;
  /** 시설 안내 — 운영 시간·규정·자주 묻는 질문 */
  guide: string;
};

export function parseInquiryAiSettings(value: string | null | undefined): InquiryAiSettings {
  try {
    const o = JSON.parse(value ?? "");
    return {
      enabled: o?.enabled === true,
      autoReply: o?.autoReply === true,
      guide: typeof o?.guide === "string" ? o.guide : "",
    };
  } catch {
    return { enabled: false, autoReply: false, guide: "" };
  }
}

const CHANNEL_CONTEXT: Record<InquiryChannel, string> = {
  FAMILY_CHAT:
    "재원생 가족(학부모·학생)과 운영진이 함께 있는 톡방에 올라온 글이다. 인사말 없이 바로 답한다.",
  PARENT_INQUIRY: "재원생 학부모가 앱으로 보낸 문의다. 인사말 없이 바로 답한다.",
  WAITLIST:
    '아직 등록하지 않은 학부모·학생이 홈페이지로 보낸 입회 문의다. 운영진이 카카오톡·문자로 보낼 글이므로 "안녕하세요, 강한선배입니다."로 시작한다.',
};

export function inquirySystemPrompt(channel: InquiryChannel, guide: string) {
  return `너는 관리형 독서실 "강한선배"의 운영진이다. 아래 [시설 안내]만 근거로 문의에 답한다.
${CHANNEL_CONTEXT[channel]}

[규칙]
- 시설 안내에 적힌 사실만 쓴다. 안내에 없는 요금·시간·규정·일정·약속·추측은 지어내지 않는다.
- 묻는 것에만 답한다. 묻지 않은 내용을 덧붙이지 않는다.
- 시간·금액·날짜는 안내에 적힌 표기 그대로 쓴다 (22:00 을 "오후 10시"로 바꾸지 않는다).
- 안내에 답이 없는 부분은 "비용은 확인한 뒤 안내드리겠습니다"처럼 쓴다. 상대는 시설 안내라는 글을 모른다 — "안내에 없다", "명시되어 있지 않다" 같은 말은 쓰지 않는다.
- 운영진이 처리할 일(결석·지각·외출 연락, 상담 신청, 일정 변경, 결제·환불, 불만)이면 잘 받았다는 말과 확인 후 안내하겠다는 말만 쓴다. 허락이나 약속을 대신 하지 않는다.
- 정중한 해요체, 1~3문장, 200자 이내. 이모지·한자·마크다운은 쓰지 않는다.
- auto 는 운영진 확인 없이 그대로 보내도 되는지다. 아래를 모두 채울 때만 true:
  · 문의가 운영 시간·위치·준비물·규정처럼 누구에게나 같은 답이 나오는 질문이다.
  · 답이 시설 안내에 그대로 적혀 있다.
  · 특정 학생의 상황(출결·성적·생활)을 볼 필요가 없고, 운영진이 처리할 일이 아니다.
- auto 가 true 면 evidence 에 근거가 된 시설 안내 문장 하나를 안내에 적힌 그대로 옮긴다. false 면 null.

[출력]
JSON 하나만: {"reply": "답변", "auto": true 또는 false, "evidence": "안내 문장" 또는 null}

[시설 안내]
${guide.trim() || "(아직 적힌 내용이 없다)"}`;
}

// ponytail: 낱말 목록 — 운영진이 직접 봐야 하는 문의를 자동 답장에서 뺀다. 돌려 말한 글은 못 거르지만
// 그때도 근거 문장 검사와 운영진 미확인 표시가 남는다. 잘못 나간 사례가 쌓이면 목록을 늘린다
const NEEDS_STAFF = /환불|퇴원|휴원|결석|지각|조퇴|외출|상담|결제|납부|미납|입금|아파|아픕|병원|불만|항의/;

const squash = (s: string) => s.replace(/\s+/g, "");
// groqChat 이 전화번호·이메일을 가리면 답변에 자리표시가 남는다 — 그대로 내보내지 않는다
const MASK_LEFTOVER = /\[(전화번호|이메일|주민등록번호|민감정보 제외)\]/;

export type InquiryDraft = { reply: string; auto: boolean };

/**
 * AI 응답(JSON)을 읽는다. auto 는 AI 가 그렇다고 해도, 근거 문장과 답변 속 숫자가 시설 안내에 실제로 있고
 * 문의가 짧고 운영진이 봐야 할 낱말이 없을 때만 인정한다.
 */
export function parseInquiryDraft(
  raw: string | null | undefined,
  question: string,
  guide: string,
): InquiryDraft | null {
  let o: { reply?: unknown; auto?: unknown; evidence?: unknown };
  try {
    o = JSON.parse(raw ?? "");
  } catch {
    return null;
  }
  const reply = typeof o?.reply === "string" ? o.reply.trim().slice(0, INQUIRY_REPLY_MAX_LEN) : "";
  if (!reply) return null;
  const evidence = typeof o.evidence === "string" ? squash(o.evidence) : "";
  const facts = squash(guide);
  const auto =
    o.auto === true &&
    evidence.length >= EVIDENCE_MIN_LEN &&
    facts.includes(evidence) &&
    // 답변에 나온 숫자(시간·금액)는 모두 안내에 있어야 한다 — 지어낸 숫자가 그대로 나가지 않게
    (reply.match(/\d+/g) ?? []).every((n) => facts.includes(n)) &&
    question.length <= AUTO_QUESTION_MAX_LEN &&
    !NEEDS_STAFF.test(question) &&
    !MASK_LEFTOVER.test(reply);
  return { reply, auto };
}
