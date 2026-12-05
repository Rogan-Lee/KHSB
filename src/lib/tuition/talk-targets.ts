// 알림톡 청구서 일괄 발송 — 납부 전 청구서를 "누구에게 보낼지"로 가른다 (순수 함수, 화면이 쓴다).
// 앱 알림을 받는 학부모에게까지 보내면 쌤포인트만 더 나가므로 기본 대상은 앱 알림을 못 받는 학부모다.

/** 알림톡 발송 판단에 쓰는 청구서별 정보 */
export type TalkReach = {
  /** 학부모 앱 알림이 닿는지 — 자녀를 연결한 학부모 계정에 알림이 켜진 기기가 있다 */
  appReach: boolean;
  /** 알림톡 청구서를 마지막으로 보낸 시각. 보낸 적 없으면 null */
  sentAt: string | null;
  /** 학부모 휴대폰 번호가 알림톡을 받을 수 있는 형식인지 */
  phoneOk: boolean;
};

// ponytail: 건당 차감 포인트는 결제선생 안내(알림톡 1건 70P) 기준 어림값. 잔액 경고에만 쓴다 — 요금이 바뀌면 이 숫자만 고친다
export const TALK_POINT_COST = 70;

/** 휴대폰번호 형식인지 (숫자만 남겨 01x 로 시작하는 10~11자리) */
export function isMobileNumber(phone: string | null | undefined): boolean {
  return /^01[016789]\d{7,8}$/.test((phone ?? "").replace(/[^0-9]/g, ""));
}

type TalkRow = {
  status: string;
  talk: TalkReach | null;
  openPayment: { onsite: unknown } | null;
};

export type TalkPlan<T> = {
  /** 앱 알림을 못 받고 알림톡도 아직 안 받은 학부모 — 기본 대상 */
  needed: T[];
  /** 앱 알림을 받는 학부모 (알림톡은 아직 안 보냄) */
  app: T[];
  /** 이미 알림톡을 보낸 청구서 — 다시 보내면 포인트가 또 나간다 */
  sent: T[];
  /** 보낼 수 없음 — 학부모 휴대폰 번호가 없거나 형식이 틀림 */
  noPhone: T[];
  /** 보낼 수 없음 — 학부모가 현장 결제를 신청해 둠 (알림톡을 보내면 결제 수단이 둘이 된다) */
  onsite: T[];
};

/** 결제 요청 상태인 청구서만 가른다. 한 청구서는 한 묶음에만 들어간다 */
export function planTalkTargets<T extends TalkRow>(rows: T[]): TalkPlan<T> {
  const plan: TalkPlan<T> = { needed: [], app: [], sent: [], noPhone: [], onsite: [] };
  for (const row of rows) {
    if (row.status !== "REQUESTED" || !row.talk) continue;
    if (!row.talk.phoneOk) plan.noPhone.push(row);
    else if (row.openPayment?.onsite) plan.onsite.push(row);
    else if (row.talk.sentAt) plan.sent.push(row);
    else if (row.talk.appReach) plan.app.push(row);
    else plan.needed.push(row);
  }
  return plan;
}
