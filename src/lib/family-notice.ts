// 가족 톡방 자동 안내의 두 모양 — 저장하는 글(예전 앱에도 그대로 보임)과 새 화면이 그리는 카드.
// 순수 함수만 둔다. 글을 만드는 쪽: mobile-push.ts · request-decisions.ts, 카드로 읽는 쪽: family-chat.ts

/** 안내 한 건 — 알림톡처럼 제목 · 본문 · 항목 줄로 나눈다. 값이 빈 항목은 빠진다 */
export type FamilyNotice = {
  title: string;
  body: string;
  rows?: [label: string, value: string | null | undefined][];
};

/**
 * 안내를 글로 —
 *   [벌점 안내]
 *
 *   김OO 학생에게 벌점을 부여했습니다.
 *
 *   ▪ 점수: 1점
 *   ▪ 사유: 자습 중 휴대폰 사용
 */
export function familyNoticeText({ title, body, rows = [] }: FamilyNotice) {
  const lines = rows.flatMap(([label, value]) => {
    const v = value?.replace(/\s+/g, " ").trim();
    return v ? [`▪ ${label}: ${v}`] : [];
  });
  return [`[${title}]`, body, ...(lines.length ? [lines.join("\n")] : [])].join("\n\n");
}

export type FamilyNoticeCard = {
  /** compact = 아이콘과 두 줄, 첫 항목 값은 제목 옆에 (입퇴실처럼 자주 오는 것), banner = 머리띠 + 항목 + 버튼 */
  layout: "compact" | "banner";
  icon: "enter" | "leave" | "return" | "merit" | "demerit" | "report" | "approved" | "rejected";
  title: string;
  body: string;
  rows: { label: string; value: string }[];
  /** 학부모 앱에서만 — 누르면 여는 화면. 경로는 앱 notification-routes.ts 허용 목록에 있어야 한다 */
  action: { label: string; url: string } | null;
};

type Look = Pick<FamilyNoticeCard, "layout" | "icon"> & { action?: FamilyNoticeCard["action"] };

const ATTENDANCE: Record<string, FamilyNoticeCard["icon"]> = {
  "입실 안내": "enter",
  "외출 안내": "leave",
  "복귀 안내": "return",
  "퇴실 안내": "leave",
};
const MERITS = { label: "상벌점 내역 보기", url: "/(parent)/(tabs)/growth?section=merits" };
const DECIDED: Record<string, FamilyNoticeCard["action"]> = {
  쪽잠: { label: "신청 내역 보기", url: "/(parent)/requests" },
  "네트워크 사용": { label: "신청 내역 보기", url: "/(parent)/requests" },
  "영단어 시험 연기": { label: "연기 신청 보기", url: "/(parent)/vocab-deferral" },
  모의고사: { label: "모의고사 보기", url: "/(parent)/exams" },
};

// ponytail: 카드 모양은 저장된 글의 제목으로 고른다 (컬럼을 늘리지 않으려고). 안내 제목을 바꾸면 여기도 같이.
// 글에 없는 값(리포트 id 등)이 필요해지면 메시지에 card 컬럼을 두는 쪽으로.
function lookOf(title: string): Look | null {
  if (ATTENDANCE[title]) return { layout: "compact", icon: ATTENDANCE[title] };
  if (title === "상점 안내") return { layout: "banner", icon: "merit", action: MERITS };
  if (title === "벌점 안내") return { layout: "banner", icon: "demerit", action: MERITS };
  if (title.endsWith("리포트")) {
    return { layout: "banner", icon: "report", action: { label: "리포트 보기", url: "/(parent)/(tabs)/reports" } };
  }
  const decided = /^(.+) (승인|확정|거절|반려)$/.exec(title);
  if (decided && decided[1] in DECIDED) {
    const ok = decided[2] === "승인" || decided[2] === "확정";
    return { layout: "banner", icon: ok ? "approved" : "rejected", action: DECIDED[decided[1]] };
  }
  return null;
}

/** familyNoticeText 로 쓴 글을 카드로 되읽는다. 모르는 모양이면 null (그냥 글로 보여 준다) */
export function familyNoticeCard(content: string, forParent: boolean): FamilyNoticeCard | null {
  const [head, ...rest] = content.split("\n\n");
  const title = /^\[(.+)\]$/.exec(head)?.[1];
  const look = title ? lookOf(title) : null;
  if (!title || !look || rest.length === 0) return null;

  const last = rest[rest.length - 1].split("\n");
  const hasRows = rest.length > 1 && last.every((line) => line.startsWith("▪ ") && line.includes(": "));
  return {
    layout: look.layout,
    icon: look.icon,
    title,
    body: (hasRows ? rest.slice(0, -1) : rest).join("\n\n"),
    rows: hasRows
      ? last.map((line) => {
          const at = line.indexOf(": ");
          return { label: line.slice(2, at), value: line.slice(at + 2) };
        })
      : [],
    action: forParent ? (look.action ?? null) : null,
  };
}
