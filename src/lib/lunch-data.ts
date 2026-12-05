import { validateMagicLink } from "@/lib/student-auth";
import { prisma } from "@/lib/prisma";
import { todayKST } from "@/lib/utils";
import { isLunchItemFrozen } from "@/lib/lunch-lock";
import { compareLunchSlot, type LunchMeal } from "@/lib/lunch-meal";

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export type LunchOrderLine = { date: string; meal: LunchMeal; name: string; price: number };

export type LunchOrderState = {
  total: number;
  items: LunchOrderLine[];
  depositClaimed: boolean; // 학부모가 "입금했어요" 알림함 (미결제 주문)
};

export type LunchChangeThread = {
  id: string;
  message: string;
  reply: string | null;
  repliedByName: string | null;
  createdAt: string;
  repliedAt: string | null;
};

export type LunchFormProps = {
  token: string;
  // 날짜 → 식사(중식 → 석식) 순. 하루에 식사마다 메뉴 하나
  menus: { id: string; date: string; meal: LunchMeal; name: string; price: number; locked: boolean }[];
  pendingMenuIds: string[];
  pendingMemo: string;
  paidMenuIds: string[];
  pending: LunchOrderState | null; // 입금 대기 중인 주문
  confirmed: LunchOrderState | null; // 입금 확인 완료된 최신 주문
  changeRequests: LunchChangeThread[]; // 변경 요청 ↔ 답변 스레드 (최신순)
  bankInfo: string | null;
  guideText: string | null;
};

export type LunchFormData = {
  studentName: string;
  form: LunchFormProps;
};

/** 토큰을 뺀 도시락 폼 상태 — 학부모 앱(ParentLink 인증)도 같은 모양을 쓴다. */
export type LunchStudentState = Omit<LunchFormProps, "token">;

/**
 * 매직링크 토큰으로 학생을 식별하고 도시락 신청 폼에 필요한 데이터를 로드.
 * 학생 포털(`/s/[token]/lunch`)과 학부모 전용(`/meal/[token]`) 양쪽에서 공용.
 * 토큰이 유효하지 않으면 null.
 */
export async function loadLunchFormData(token: string): Promise<LunchFormData | null> {
  const session = await validateMagicLink(token);
  if (!session) return null;
  const state = await loadLunchStateForStudent(session.student.id);
  return { studentName: session.student.name, form: { token, ...state } };
}

/** 학생 ID 기준 도시락 상태 로드 (인증은 호출 측 책임 — 매직링크 또는 학부모 앱 ParentLink). */
export async function loadLunchStateForStudent(studentId: string): Promise<LunchStudentState> {
  const today = todayKST();
  const now = new Date();

  const [menus, orders, changeRequests, setting] = await Promise.all([
    prisma.lunchMenu.findMany({
      // 마감한 메뉴도 일단 불러온다 — 이미 신청한 줄이면 "마감"으로 보여 줘야 한다(아래에서 거름)
      where: { date: { gte: today } },
      orderBy: [{ date: "asc" }, { meal: "asc" }], // enum 선언 순서 = 중식 → 석식
    }),
    prisma.lunchOrder.findMany({
      where: { studentId },
      orderBy: { createdAt: "desc" },
      include: { items: { include: { menu: true } } },
    }),
    prisma.lunchChangeRequest.findMany({
      where: { studentId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.lunchSetting.findUnique({ where: { id: "default" } }),
  ]);

  const pendingOrder = orders.find((o) => o.paidStatus === "PENDING") ?? null;
  const confirmedOrder = orders.find((o) => o.paidStatus === "PAID") ?? null;
  const paidItems = orders
    .filter((o) => o.paidStatus === "PAID")
    .flatMap((o) => o.items);
  const paidMenuIds = new Set(paidItems.map((i) => i.menuId));

  const toState = (o: (typeof orders)[number]): LunchOrderState => {
    const items = o.items
      .map((i) => ({ date: ymd(i.menu.date), meal: i.menu.meal, name: i.menu.name, price: i.price }))
      .sort(compareLunchSlot);
    return {
      total: items.reduce((s, it) => s + it.price, 0),
      items,
      depositClaimed: !!o.depositClaimedAt,
    };
  };

  // 운영진이 마감한 메뉴는 새로 고를 수 없게 숨기되, 이미 입금 대기 신청에 들어 있으면 "마감"(변경 불가)으로 보여 준다
  const pendingIds = new Set(pendingOrder?.items.map((i) => i.menuId));

  return {
    menus: menus
      .filter((m) => !m.closed || pendingIds.has(m.id))
      .map((m) => ({
        id: m.id,
        date: ymd(m.date),
        meal: m.meal,
        name: m.name,
        price: m.price,
        locked: isLunchItemFrozen(m, now),
      })),
    pendingMenuIds: pendingOrder ? pendingOrder.items.map((i) => i.menuId) : [],
    pendingMemo: pendingOrder?.memo ?? "",
    paidMenuIds: [...paidMenuIds],
    pending: pendingOrder ? toState(pendingOrder) : null,
    confirmed: confirmedOrder ? toState(confirmedOrder) : null,
    changeRequests: changeRequests.map((c) => ({
      id: c.id,
      message: c.message,
      reply: c.reply,
      repliedByName: c.repliedByName,
      createdAt: c.createdAt.toISOString(),
      repliedAt: c.repliedAt?.toISOString() ?? null,
    })),
    bankInfo: setting?.bankInfo ?? null,
    guideText: setting?.guideText ?? null,
  };
}
