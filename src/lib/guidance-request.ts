// 지도 요청 — 학부모가 "아이를 이렇게 지도해 주세요"라고 남기는 요청. 학부모 문의(Communication, PARENT_REQUEST)에
// "[지도 요청]" 머리말로 쌓이고, 운영진이 학생 지시로 바꿔 보낸다 (src/lib/student-instructions.ts).
// 학부모가 앱에서 직접 쓰거나, 운영진이 카카오톡·문자로 받은 글을 붙여 넣어 등록한다.
// 여기는 순수 함수만 둔다 — 클라이언트 컴포넌트도 import 한다 (DB·AI 의존 없음).

export const GUIDE_LABEL = "지도 요청";
export const GUIDE_PREFIX = `[${GUIDE_LABEL}] `;

export function isGuidanceRequest(content: string) {
  return content.startsWith(`[${GUIDE_LABEL}]`);
}

/** 운영진이 대신 적은 요청을 받은 경로 */
export const REQUEST_CHANNELS = { KAKAO: "카카오톡", SMS: "문자", PHONE: "전화" } as const;
export type RequestChannel = keyof typeof REQUEST_CHANNELS;

export function channelLabel(channel: string | null | undefined) {
  return channel && Object.hasOwn(REQUEST_CHANNELS, channel) ? REQUEST_CHANNELS[channel as RequestChannel] : null;
}

export const PASTED_REQUEST_MAX_LEN = 1000;
export const RESULT_MAX_LEN = 500;
/** 학부모에게 직접 보낸 답장 기록 — 만들어 준 글(지시 500 + 결과 500 + 인사말)을 고쳐 쓸 여유까지 */
export const REPLY_MAX_LEN = 1500;
/** 지시를 보낸 뒤 이만큼 지나도 결과가 없으면 "결과 남기기"를 챙기게 한다 */
export const RESULT_DUE_DAYS = 3;

/** PC 카카오톡에서 말풍선 여러 개를 복사하면 줄마다 "[이름] [오후 3:02] " 가 붙는다 — 떼어 낸다 */
export function cleanPastedMessage(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[[^\]]{1,30}\]\s*\[(오전|오후)\s*\d{1,2}:\d{2}\]\s*/, ""))
    .join("\n")
    .trim();
}

/**
 * 붙여 넣은 글에 이름이 나온 학생 — 딱 한 명일 때만 고른다. 성까지 적힌 이름을 먼저 보고,
 * 없으면 성을 뗀 이름("민준이가")을 본다. 애매하면 null (운영진이 직접 고른다).
 */
export function guessStudentId(text: string, students: { id: string; name: string }[]) {
  const full = students.filter((s) => s.name.length >= 2 && text.includes(s.name));
  if (full.length === 1) return full[0].id;
  if (full.length > 1) return null;
  const given = students.filter((s) => s.name.length >= 3 && text.includes(s.name.slice(1)));
  return given.length === 1 ? given[0].id : null;
}

/** 결과를 남길 때가 된 지시 — 학부모 요청에서 나왔고, 보낸 지 RESULT_DUE_DAYS 일이 지났는데 결과가 없다 */
export function isResultDue(
  item: { sentAt: string | null; request: unknown; result: unknown },
  now = Date.now(),
) {
  if (!item.request || item.result || !item.sentAt) return false;
  return now - Date.parse(item.sentAt) >= RESULT_DUE_DAYS * 86_400_000;
}

/**
 * 운영진이 답장을 직접 보내야 하는지 — 앱 알림을 받지 못하는 학부모에게 아직 알리지 않은 내용이 있다.
 * 보낸 적이 없거나, 마지막으로 보낸 뒤에 학생 확인·결과가 새로 생겼을 때.
 */
export function isReplyDue(item: {
  parentInApp: boolean;
  sentAt: Date | null;
  ackedAt: Date | null;
  resultAt: Date | null;
  replySentAt: Date | null;
}) {
  if (item.parentInApp || !item.sentAt) return false;
  if (!item.replySentAt) return true;
  const replied = item.replySentAt.getTime();
  return [item.ackedAt, item.resultAt].some((at) => at != null && at.getTime() > replied);
}

/**
 * "12월 5일 오후 4:40" (한국 시간). toLocaleString("ko-KR") 은 실행 환경의 ICU 판에 따라 "PM 4:40" 으로도 나와서
 * (CI 에서 확인) 직접 만든다 — 한국은 서머타임이 없어 UTC+9 고정이다.
 */
function kstLabel(at: Date) {
  const kst = new Date(at.getTime() + 9 * 3_600_000);
  const hour = kst.getUTCHours();
  const minute = String(kst.getUTCMinutes()).padStart(2, "0");
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${minute}`;
}

/**
 * 학부모에게 보낼 답장 — 앱을 쓰지 않는 학부모에게 운영진이 카카오톡·문자로 붙여 넣는다.
 * 전달한 문장과 시각, 학생이 확인한 시각, 남긴 결과를 그대로 적는다. 직원 이름은 넣지 않는다.
 */
export function buildParentReplyText(input: {
  facilityName: string;
  studentName: string;
  content: string;
  sentAt: Date;
  ackedAt: Date | null;
  resultNote: string | null;
}) {
  const lines = [
    `안녕하세요, ${input.facilityName}입니다.`,
    `요청하신 내용을 ${kstLabel(input.sentAt)}에 ${input.studentName} 학생에게 아래와 같이 전달했습니다.`,
    "",
    `"${input.content}"`,
    "",
    input.ackedAt
      ? `${input.studentName} 학생은 ${kstLabel(input.ackedAt)}에 확인했습니다.`
      : "학생이 확인하면 다시 알려 드리겠습니다.",
  ];
  if (input.resultNote) lines.push("", `이후 경과: ${input.resultNote}`);
  return lines.join("\n");
}
