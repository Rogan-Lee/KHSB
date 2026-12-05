// 학생 지시 — 운영진 받은함(학부모 요청 + AI 초안 승인) · 학생 받은 지시 · 확인.
// 서버: src/lib/student-instructions.ts, src/app/api/mobile/v1/{staff,student}/instructions
// 학생 응답에는 학부모 요청 원문이 없다 (원장 결정 2026-11-16 — 학생은 조교 지시로만 본다).

import { mutateMobileApi } from '@/lib/mobile-api';

export const STAFF_INSTRUCTIONS_PATH = '/api/mobile/v1/staff/instructions';
export const STUDENT_INSTRUCTIONS_PATH = '/api/mobile/v1/student/instructions';
export const staffStudentInstructionsPath = (studentId: string) =>
  `${STAFF_INSTRUCTIONS_PATH}?studentId=${encodeURIComponent(studentId)}`;

export const INSTRUCTION_MAX_LEN = 500;
// 아래 둘은 서버 src/lib/guidance-request.ts 와 같은 값
export const RESULT_MAX_LEN = 500;
/** 지시를 보낸 뒤 이만큼 지나도 결과가 없으면 "결과 남기기"를 챙기게 한다 */
export const RESULT_DUE_DAYS = 3;

/** 학생에게 보일 문장에 학부모를 떠올리게 하는 말 — 서버 mentionsParent 와 같은 규칙. 보내기 전 경고만 */
export const mentionsParent = (text: string) => /부모|어머니|어머님|아버지|아버님|엄마|아빠|보호자/.test(text);

/** 운영진이 학부모 대신 적은 요청을 받은 경로 (등록은 웹 대시보드에서만 한다) */
export type RequestChannel = 'KAKAO' | 'SMS' | 'PHONE';
const CHANNEL_LABEL: Record<RequestChannel, string> = { KAKAO: '카카오톡', SMS: '문자', PHONE: '전화' };
/** 받은 경로 이름 — 학부모가 앱에서 쓴 요청(null)·예전 서버(undefined)·모르는 값은 null */
export const channelLabel = (channel: RequestChannel | null | undefined) =>
  (channel ? CHANNEL_LABEL[channel] : null) ?? null;

export type InstructionStudent = { id: string; name: string; grade: string };

/** 학생이 보는 지시 */
export type StudentInstruction = {
  id: string;
  content: string;
  sentByName: string | null;
  sentAt: string | null;
  ackedAt: string | null;
};

export type StudentInstructionsResponse = { items: StudentInstruction[]; unacked: number };

/**
 * 운영진이 보는 지시 — request 는 학부모 요청에서 나온 경우 원본.
 * channel·parentInApp·result·replyText·reply·replyDue 는 예전 서버가 보내지 않는다 — 없으면(undefined) 그 기능을 숨긴다.
 */
export type StaffInstruction = StudentInstruction & {
  isDraft: boolean;
  createdAt: string;
  student: InstructionStudent;
  request: {
    id: string;
    content: string;
    createdAt: string;
    createdByName: string;
    /** 운영진이 대신 적은 요청을 받은 경로 — 학부모가 앱에서 쓴 요청은 null */
    channel?: RequestChannel | null;
    /** 요청한 학부모가 앱 알림을 받는지 — false 면 replyText 를 운영진이 직접 보낸다 */
    parentInApp?: boolean;
  } | null;
  /** 지시한 뒤의 결과 — 요청한 학부모에게 전달된다 (학생 응답에는 없다) */
  result?: { note: string; at: string | null; byName: string | null } | null;
  /** 학부모에게 카카오톡·문자로 보낼 답장 글(전달한 문장·시각·결과, 고쳐 써도 된다) — 학부모 요청으로 보낸 지시만 */
  replyText?: string | null;
  /** 운영진이 학부모에게 직접 보낸 답장 기록 (가장 최근 것) */
  reply?: { text: string; at: string; byName: string | null } | null;
  /** 앱 알림을 받지 못하는 학부모에게 아직 알리지 않은 내용이 있다 — 답장을 직접 보내고 기록한다 */
  replyDue?: boolean;
};

export const REPLY_MAX_LEN = 1500;

/** 결과를 남길 때가 된 지시 — 학부모 요청에서 나왔고, 보낸 지 RESULT_DUE_DAYS 일이 지났는데 결과가 없다 (서버 isResultDue 와 같은 규칙) */
export function isResultDue(item: StaffInstruction, now = Date.now()) {
  // result 가 undefined 면 예전 서버라 결과를 남길 수 없다 — null(아직 안 남김)일 때만 챙긴다
  if (!item.request || item.result !== null || !item.sentAt) return false;
  return now - Date.parse(item.sentAt) >= RESULT_DUE_DAYS * 86_400_000;
}

/** 처리 안 한 학부모 요청 (+ AI 초안) */
export type PendingParentRequest = {
  id: string;
  /** "[학습] 수학 더 시켜 주세요" 처럼 종류 접두어가 붙어 있다 */
  content: string;
  createdAt: string;
  createdByName: string;
  student: InstructionStudent;
  draft: { id: string; content: string } | null;
  channel?: RequestChannel | null;
  /** false 면 보낸 뒤 답장을 운영진이 직접 보낸다 */
  parentInApp?: boolean;
};

export type InstructionInboxResponse = { pending: PendingParentRequest[]; sent: StaffInstruction[] };
export type StaffStudentInstructionsResponse = { items: StaffInstruction[] };

export function sendInstruction(body: {
  studentId: string;
  content: string;
  requestId?: string;
  draftId?: string;
}) {
  return mutateMobileApi<{ item: StaffInstruction }>(STAFF_INSTRUCTIONS_PATH, 'POST', body);
}

export function discardInstructionDraft(id: string) {
  return mutateMobileApi<{ ok: true }>(`${STAFF_INSTRUCTIONS_PATH}/${id}`, 'DELETE');
}

/** AI 초안 다시 만들기 — 시킬 일이 없다고 보면 422 */
export function regenerateInstructionDraft(requestId: string) {
  return mutateMobileApi<{ draft: { id: string; content: string } }>(
    `${STAFF_INSTRUCTIONS_PATH}/draft`,
    'POST',
    { requestId },
  );
}

/**
 * 지시한 뒤의 결과 남기기 (2~500자) — 학부모 요청으로 보낸 지시만, 아니면 404.
 * 처음 남길 때만 학부모에게 알림이 가고, 다시 저장하면 알림 없이 글만 바뀐다.
 */
export function recordInstructionResult(id: string, note: string) {
  return mutateMobileApi<{ item: StaffInstruction }>(`${STAFF_INSTRUCTIONS_PATH}/${id}/result`, 'POST', { note });
}

/** 학부모에게 카카오톡·문자·전화로 직접 보낸 답장 기록 — 보낸 글·사람·시각이 남는다 (앱 알림은 가지 않는다) */
export function recordParentReply(id: string, text: string) {
  return mutateMobileApi<{ item: StaffInstruction }>(`${STAFF_INSTRUCTIONS_PATH}/${id}/reply`, 'POST', { text });
}

export function ackInstruction(id: string) {
  return mutateMobileApi<{ ok: true }>(`${STUDENT_INSTRUCTIONS_PATH}/${id}/ack`, 'POST');
}
