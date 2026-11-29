// 직원 현장 운영(입퇴실·학생 프로필·상벌점·휴대폰 제출·좌석 현황) — 응답 타입과 클라이언트 함수.
// 서버: src/lib/mobile-data.ts · mobile-staff-ops*.ts, 라우트 /api/mobile/v1/staff/*

import {
  mutateMobileApi,
  type StaffAttendanceItem,
  type StaffAttendanceResponse,
  type StaffStudentDetail,
} from '@/lib/mobile-api';

// ─── 입퇴실 ─────────────────────────────────────────────────────────

export type AttendanceStatus = StaffAttendanceItem['status'];

export type AttendanceTypeCode =
  'NORMAL' | 'ABSENT' | 'TARDY' | 'EARLY_LEAVE' | 'APPROVED_ABSENT' | 'NOTIFIED_ABSENT';

export type OpsAttention = {
  severity: 'high' | 'medium' | 'low';
  manual: boolean;
  reasons: string[];
};

/** GET /staff/attendance 항목 (기존 필드 + 확장) */
export type OpsAttendanceItem = StaffAttendanceItem & {
  attendanceType: AttendanceTypeCode | null;
  attention: OpsAttention | null;
  dailyNote: string | null;
  parentPhone: string | null;
  phone: string | null;
  school: string | null;
  unreadRequests: number;
};

export type OpsAttendanceResponse = Omit<StaffAttendanceResponse, 'items' | 'summary'> & {
  items: OpsAttendanceItem[];
  summary: StaffAttendanceResponse['summary'] & {
    checkedOut: number;
    inRoom: number;
    notArrived: number;
    unreadRequests: number;
  };
};

export type AttendanceAction =
  | 'CHECK_IN'
  | 'CHECK_OUT'
  | 'START_OUTING'
  | 'RETURN'
  | 'MARK_ABSENT'
  | 'SET_TIMES'
  | 'ADD_OUTING'
  | 'EDIT_OUTING'
  | 'DELETE_OUTING';

export type AttendancePatch = {
  action: AttendanceAction;
  checkIn?: string | null;
  checkOut?: string | null;
  type?: Exclude<AttendanceTypeCode, 'EARLY_LEAVE'>;
  notes?: string | null;
  outStart?: string | null;
  outEnd?: string | null;
  reason?: string | null;
  outingId?: string;
};

export function patchAttendance(studentId: string, body: AttendancePatch) {
  return mutateMobileApi<{ ok: true }>(`/api/mobile/v1/staff/attendance/${studentId}`, 'PATCH', body);
}

// ─── 학생 검색 ──────────────────────────────────────────────────────

export type OpsStudentsResponse = { items: OpsAttendanceItem[] };

// ─── 상벌점 ─────────────────────────────────────────────────────────

export type MeritType = 'MERIT' | 'DEMERIT';

export type MeritItem = {
  id: string;
  date: string;
  type: MeritType;
  points: number;
  reason: string;
  category: string | null;
  visibleInReport: boolean;
  createdAt: string;
  createdByName: string | null;
  mine: boolean;
};

export type MeritTotals = {
  month: { merit: number; demerit: number };
  total: { merit: number; demerit: number };
};

export type OpsMeritsResponse = {
  categories: string[];
  items: MeritItem[];
  recentReasons: Record<MeritType, string[]>;
  summary: MeritTotals | null;
};

export type MeritInput = {
  studentId: string;
  type: MeritType;
  points: number;
  reason: string;
  category?: string | null;
  date?: string;
};

export function createMerit(input: MeritInput) {
  return mutateMobileApi<{ item: MeritItem; studentId: string }>(
    '/api/mobile/v1/staff/merits',
    'POST',
    input
  );
}

export function deleteMerit(meritId: string) {
  return mutateMobileApi<{ ok: true; studentId: string }>(`/api/mobile/v1/staff/merits/${meritId}`, 'DELETE');
}

// ─── 학부모 요청 · 운영진 전달 ───────────────────────────────────────

export type CommunicationType = 'PARENT_REQUEST' | 'STAFF_NOTE';

export type CommunicationItem = {
  id: string;
  type: CommunicationType;
  typeLabel: string;
  content: string;
  isChecked: boolean;
  checkedAt: string | null;
  createdAt: string;
  createdByName: string;
};

export function createCommunication(studentId: string, body: { type: CommunicationType; content: string }) {
  return mutateMobileApi<{ item: CommunicationItem }>(
    `/api/mobile/v1/staff/student/${studentId}/communications`,
    'POST',
    body
  );
}

export function checkCommunication(studentId: string, communicationId: string) {
  return mutateMobileApi<{ item: CommunicationItem }>(
    `/api/mobile/v1/staff/student/${studentId}/communications/${communicationId}`,
    'PATCH',
    { isChecked: true }
  );
}

// ─── 학생 프로필 (GET /staff/student/[id]) ───────────────────────────

export type ExamTypeCode = 'OFFICIAL_MOCK' | 'PRIVATE_MOCK' | 'SCHOOL_EXAM' | 'DUFF';

export type AttendanceDay = {
  date: string;
  weekday: number;
  isToday: boolean;
  scheduled: boolean;
  scheduleStart: string | null;
  scheduleEnd: string | null;
  record: {
    type: AttendanceTypeCode;
    typeLabel: string;
    checkIn: string | null;
    checkOut: string | null;
    notes: string | null;
  } | null;
};

export type OpsStudentProfile = Omit<StaffStudentDetail, 'info' | 'scores'> & {
  info: StaffStudentDetail['info'] & { mentorName: string | null };
  scores: (Omit<StaffStudentDetail['scores'][number], 'examType'> & { examType: ExamTypeCode })[];
  today: OpsAttendanceItem | null;
  attention: OpsAttention | null;
  attendance14: {
    days: AttendanceDay[];
    summary: { normal: number; tardy: number; absent: number; excused: number };
  };
  merits: MeritTotals & { recent: MeritItem[] };
  communications: { items: CommunicationItem[]; unchecked: number };
  mentorings: {
    id: string;
    scheduledAt: string;
    status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'RESCHEDULED';
    statusLabel: string;
    mentorName: string;
    summary: string | null;
  }[];
};

export const studentProfilePath = (id: string) => `/api/mobile/v1/staff/student/${id}`;

// ─── 휴대폰 제출 ────────────────────────────────────────────────────
// 서버: src/lib/mobile-staff-ops-phone.ts · 칸 판정 규칙은 @/features/staff-ops/phone-locker

export type PhoneCheckStatus = 'SUBMITTED' | 'NOT_SUBMITTED' | 'ABSENT' | 'EXEMPT';

/** 기준 시각에 학생이 어디 있었는지 — 자리에 있음 · 외출 중 · 퇴실 · 미입실 */
export type PhoneSlotState = 'HERE' | 'OUTING' | 'LEFT' | 'NONE';

export type PhoneCheckRecord = { status: PhoneCheckStatus; note: string | null } | null;

export type PhoneCheckRow = {
  studentId: string;
  name: string;
  seat: string | null;
  grade: string;
  /** 검사 대상 — state === 'HERE' (폰이 보관함에 있어야 하는 학생) */
  checkedIn: boolean;
  state: PhoneSlotState;
  checkInAt: string | null; // "HH:MM"
  checkOutAt: string | null; // "HH:MM"
  record: PhoneCheckRecord;
  /** 이날 앞 교시 중 가장 최근 기록 — 지난 교시 미제출·면제 이어 보기 */
  prior: PhoneCheckStatus | null;
};

export type PhoneCheckPeriod = { no: number; start: string; end: string };

export type PhoneCheckResponse = {
  date: string;
  /** 0 = 입실, 1~ = 교시 */
  period: number;
  /** 오늘 지금 기준으로 판정했는지 (지난 교시·지난 날은 false) */
  live: boolean;
  isToday: boolean;
  /** 오늘의 지금 교시 (다른 날은 null) */
  currentPeriod: number | null;
  periods: PhoneCheckPeriod[];
  rows: PhoneCheckRow[];
  /** 이 교시 마지막 기록 — 언제(ISO) · 누가 */
  lastCheck: { at: string; by: string | null } | null;
  /** 이날 기록이 하나라도 있는 교시 */
  checkedPeriods: number[];
  /** 보관함 칸 배치 — 줄(위 선반부터) × 칸, 값 = 좌석 번호, null = 빈 칸 */
  locker: (number | null)[][];
};

/** period: 0 | 교시 번호 | 'current'(오늘은 지금 교시, 다른 날은 입실) */
export const phoneCheckPath = (date: string, period: number | 'current') =>
  `/api/mobile/v1/staff/phone-check?date=${date}&period=${period}`;

export function setPhoneCheck(
  studentId: string,
  body: { date: string; period: number; status: PhoneCheckStatus; note?: string | null }
) {
  return mutateMobileApi<{ ok: true; record: { status: PhoneCheckStatus; note: string | null } }>(
    `/api/mobile/v1/staff/phone-check/${studentId}`,
    'PUT',
    body
  );
}

/** 그 교시 기록 지우기 — 검사 중 누른 칸 되돌리기 */
export function clearPhoneCheck(studentId: string, q: { date: string; period: number }) {
  return mutateMobileApi<{ ok: true }>(
    `/api/mobile/v1/staff/phone-check/${studentId}?date=${q.date}&period=${q.period}`,
    'DELETE'
  );
}

/** 기록 없는 학생만 '제출'(exemptIds 는 '면제')로 — 검사 완료 */
export function bulkPhoneSubmitted(body: {
  date: string;
  period: number;
  studentIds: string[];
  exemptIds?: string[];
}) {
  return mutateMobileApi<{ count: number }>('/api/mobile/v1/staff/phone-check/bulk', 'POST', body);
}

// ─── 좌석 현황 ──────────────────────────────────────────────────────

export type SeatLayoutCell = number | null;

export type SeatLayoutBottomItem =
  { kind: 'facility'; label: string; flex: number } | { kind: 'seat'; seat: number } | { kind: 'aisle' };

export type SeatLayoutRoom = {
  key: 'K' | 'H';
  label: string;
  colHeight: number;
  blocks: SeatLayoutCell[][][];
  bottom: SeatLayoutBottomItem[];
  overlay: { label: string; row: number; span: number } | null;
};

export type SeatMapResponse = {
  date: string;
  rooms: SeatLayoutRoom[];
  items: OpsAttendanceItem[];
  summary: OpsAttendanceResponse['summary'];
};
