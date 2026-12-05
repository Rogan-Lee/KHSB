// 문의 답변 자동화 — 원장님이 적어 둔 지식 문서(inquiry-knowledge.ts)를 근거로 AI 가 답변 초안을 쓴다.
// 먼저 응대를 켜면 캐릭터(기본 "강한이")가 채널톡 ALF 처럼 먼저 답한다: 문서에 답이 그대로 있으면 바로 답하고,
// 없으면 운영진에게 넘겼다고 알린 뒤 빠진다.
// 여기는 순수 함수만 둔다 — 클라이언트 컴포넌트에서도 import 한다. AI 호출은 inquiry-reply-ai.ts.

export const INQUIRY_AI_KEY = "inquiry.ai";
/** 답하는 캐릭터의 기본 이름 — 설정에서 바꾼다. 가족 톡방 말풍선·학부모 문의 답장에 그대로 보인다 */
export const DEFAULT_AI_NAME = "강한이 · AI";
export const AI_NAME_MAX_LEN = 20;
/** 답을 못 하는 문의를 운영진에게 넘길 때 캐릭터가 남기는 말 (채널톡 ALF 의 상담원 연결 안내에 해당) */
export const HANDOFF_TEXT = "담당 선생님께 전달했어요. 확인하고 답변드릴게요.";
export const INQUIRY_REPLY_MAX_LEN = 1000;
/** 이보다 긴 글은 단순 질문으로 보지 않는다 */
const AUTO_QUESTION_MAX_LEN = 200;
const EVIDENCE_MIN_LEN = 6;

export type InquiryChannel = "FAMILY_CHAT" | "PARENT_INQUIRY" | "WAITLIST";

export type InquiryAiSettings = {
  /** 꺼져 있으면 문의 글을 AI 로 보내지 않는다 (초안·자동 답장 모두) */
  enabled: boolean;
  /** 캐릭터가 먼저 응대 — 문서에 답이 있으면 바로 답하고, 없으면 운영진에게 넘긴다고 알린다 */
  autoReply: boolean;
  /** 답하는 캐릭터 이름 */
  name: string;
  /** 예전 "시설 안내" 한 칸 — 지금은 지식 문서 목록에 문서 하나로 보인다 (고치면 문서로 옮겨 가고 비워진다) */
  guide: string;
};

export function parseInquiryAiSettings(value: string | null | undefined): InquiryAiSettings {
  try {
    const o = JSON.parse(value ?? "");
    return {
      enabled: o?.enabled === true,
      autoReply: o?.autoReply === true,
      name: aiName(o?.name),
      guide: typeof o?.guide === "string" ? o.guide : "",
    };
  } catch {
    return { enabled: false, autoReply: false, name: DEFAULT_AI_NAME, guide: "" };
  }
}

/** 비어 있으면 기본 이름 */
export function aiName(value: unknown) {
  return (typeof value === "string" && value.trim().slice(0, AI_NAME_MAX_LEN)) || DEFAULT_AI_NAME;
}

// 학부모 문의 답장(Communication.repliedByName)에는 캐릭터가 답했다는 표시를 앞에 붙여 둔다 —
// 이름을 바꿔도, 직원 이름과 겹쳐도 구분된다.
const AI_REPLIER_PREFIX = "AI:";
export const aiReplier = (name: string) => `${AI_REPLIER_PREFIX}${name}`;
export function parseReplier(repliedByName: string | null | undefined) {
  const v = repliedByName ?? "";
  return v.startsWith(AI_REPLIER_PREFIX)
    ? { ai: true, name: v.slice(AI_REPLIER_PREFIX.length) }
    : { ai: false, name: v || "운영진" };
}

const CHANNEL_CONTEXT: Record<InquiryChannel, string> = {
  FAMILY_CHAT:
    "재원생 가족(학부모·학생)과 운영진이 함께 있는 톡방에 올라온 글이다. 글 앞에 쓴 사람(학부모·학생)이 적혀 있다. 인사말 없이 바로 답한다.",
  PARENT_INQUIRY: "재원생 학부모가 앱으로 보낸 문의다. 인사말 없이 바로 답한다.",
  WAITLIST:
    '아직 등록하지 않은 학부모·학생이 홈페이지로 보낸 입회 문의다. 운영진이 카카오톡·문자로 보낼 글이므로 "안녕하세요, 강한선배입니다."로 시작한다.',
};

export function inquirySystemPrompt(channel: InquiryChannel, knowledge: string) {
  return `너는 관리형 독서실 "강한선배"의 운영진이다. 아래 [참고 문서]만 근거로 문의에 답한다.
${CHANNEL_CONTEXT[channel]}

[규칙]
- 참고 문서에 적힌 사실만 쓴다. 문서에 없는 요금·시간·규정·일정·약속·추측은 지어내지 않는다.
- 묻는 것에만 답한다. 묻지 않은 내용을 덧붙이지 않는다.
- 시간·금액·날짜는 문서에 적힌 표기 그대로 쓴다 (22:00 을 "오후 10시"로 바꾸지 않는다).
- 문서에 답이 없는 부분은 "비용은 확인한 뒤 안내드리겠습니다"처럼 쓴다. 상대는 참고 문서를 모른다 — "문서에 없다", "안내에 없다", "명시되어 있지 않다" 같은 말은 쓰지 않는다.
- 운영진이 처리할 일(결석·지각·외출 연락, 상담 신청, 일정 변경, 결제·환불, 불만)이면 잘 받았다는 말과 확인 후 안내하겠다는 말만 쓴다. 허락이나 약속을 대신 하지 않는다.
- 정중한 해요체, 1~3문장, 200자 이내. 이모지·한자·마크다운은 쓰지 않는다.
- type 은 이 글을 어떻게 다룰지다.
  · "answer": 운영 시간·위치·준비물·규정처럼 누구에게나 같은 답이 나오는 질문이고, 답이 참고 문서에 그대로 적혀 있다. 특정 학생의 상황(출결·성적·생활)을 볼 필요가 없고 운영진이 처리할 일도 아니다.
  · "handoff": 운영진이 답하거나 처리해야 하는 질문·요청·연락이다 (answer 가 아닌 문의는 모두 여기).
  · "none": 운영진이 답할 필요가 없는 글이다 — 인사, 감사, "네"·"알겠습니다" 같은 대답, 학부모와 학생이 서로에게 하는 말("끝나고 전화해", "엄마 오늘 늦어").
- answer 면 evidence 에 근거가 된 문서 본문의 문장 하나를 적힌 그대로 옮긴다 (제목 줄 말고). 아니면 null.
- reply 는 answer 면 답변, handoff 면 운영진이 고쳐서 보낼 답변 초안, none 이면 빈 문자열.

[출력]
JSON 하나만: {"type": "answer" 또는 "handoff" 또는 "none", "reply": "답변", "evidence": "문서 문장" 또는 null}

[참고 문서]
${knowledge.trim() || "(이 문의와 관련된 문서가 없다)"}`;
}

// ponytail: 낱말 목록 — 운영진이 직접 봐야 하는 문의를 자동 답장에서 뺀다. 돌려 말한 글은 못 거르지만
// 그때도 근거 문장 검사와 운영진 미확인 표시가 남는다. 잘못 나간 사례가 쌓이면 목록을 늘린다
const NEEDS_STAFF = /환불|퇴원|휴원|결석|지각|조퇴|외출|상담|결제|납부|미납|입금|아파|아픕|병원|불만|항의/;

export const squash = (s: string) => s.replace(/\s+/g, "");
// groqChat 이 전화번호·이메일을 가리면 답변에 자리표시가 남는다 — 그대로 내보내지 않는다
const MASK_LEFTOVER = /\[(전화번호|이메일|주민등록번호|민감정보 제외)\]/;

export type InquiryDraft = {
  /** answer 면 답변, handoff 면 운영진용 초안 */
  reply: string;
  /** 확인 없이 그대로 보내도 된다 */
  auto: boolean;
  /** 운영진이 답해야 한다 — 캐릭터는 넘겼다고만 알린다 */
  handoff: boolean;
  /** auto 일 때 근거가 된 문서 문장 (공백 없이) — 어느 문서에서 나왔는지 찾는 데 쓴다 */
  evidence: string;
};

/**
 * AI 응답(JSON)을 읽는다. 답이 필요 없는 글이면 null.
 * auto 는 AI 가 answer 라고 해도, 근거 문장과 답변 속 숫자가 AI 에 넘긴 참고 문서에 실제로 있고
 * 문의가 짧고 운영진이 봐야 할 낱말이 없을 때만 인정한다. 못 미치면 운영진에게 넘긴다.
 */
export function parseInquiryDraft(
  raw: string | null | undefined,
  question: string,
  knowledge: string,
): InquiryDraft | null {
  let o: { type?: unknown; reply?: unknown; evidence?: unknown };
  try {
    o = JSON.parse(raw ?? "");
  } catch {
    return null;
  }
  if (o?.type !== "answer" && o?.type !== "handoff") return null;
  const reply = typeof o.reply === "string" ? o.reply.trim().slice(0, INQUIRY_REPLY_MAX_LEN) : "";
  const evidence = typeof o.evidence === "string" ? squash(o.evidence) : "";
  const facts = squash(knowledge);
  const auto =
    o.type === "answer" &&
    !!reply &&
    evidence.length >= EVIDENCE_MIN_LEN &&
    facts.includes(evidence) &&
    // 답변에 나온 숫자(시간·금액)는 모두 문서에 있어야 한다 — 지어낸 숫자가 그대로 나가지 않게
    (reply.match(/\d+/g) ?? []).every((n) => facts.includes(n)) &&
    question.length <= AUTO_QUESTION_MAX_LEN &&
    !NEEDS_STAFF.test(question) &&
    !MASK_LEFTOVER.test(reply);
  return { reply, auto, handoff: !auto, evidence: auto ? evidence : "" };
}
