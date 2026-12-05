// 도시락 신청 화면은 학부모·학생이 같이 쓴다. 역할별 차이(조회 경로·저장 함수·자녀 칩)는 어댑터로 넘긴다.
// 서버 응답 → 화면용 값 변환도 여기 한 곳에서 한다 (식사 구분을 모르는 옛 서버 응답 채우기).
// 이 파일은 import 를 두지 않는다 — 루트 vitest(src/lib/__tests__/mobile-lunch-meal.test.ts)가 상대 경로로 불러오는데,
// 루트 tsconfig 에서는 앱의 "@/..." 경로를 찾지 못한다. 그래서 도시락 응답 타입도 lib/api 가 아니라 여기에 둔다.

// ─── 서버 응답 — 학부모 /parent/lunch 와 학생 /student/lunch 가 같은 모양 ───

/** 식사 — 중식 / 석식 */
export type LunchMeal = 'LUNCH' | 'DINNER';

/**
 * meal·menuName 은 식사 구분이 생긴 서버부터 온다 (옛 서버에는 없다).
 * name 은 옛 앱 표시용이라 석식이면 "[석식] " 이 붙는다 — 화면에는 menuName 을 쓴다.
 */
type RawMealFields = { meal?: LunchMeal; menuName?: string; name: string };
type RawLunchMenu = RawMealFields & { id: string; date: string; price: number; locked: boolean };
type RawLunchOrderLine = RawMealFields & { date: string; price: number };
type RawLunchOrderState = { total: number; items: RawLunchOrderLine[]; depositClaimed: boolean };

export type LunchChangeThread = {
  id: string;
  message: string;
  reply: string | null;
  repliedByName: string | null;
  createdAt: string;
  repliedAt: string | null;
};

export type LunchResponse = {
  studentName: string;
  /** 날짜 → 식사(중식 → 석식) 순. 같은 date 가 중식·석식으로 두 번 올 수 있다 */
  menus: RawLunchMenu[];
  pendingMenuIds: string[];
  pendingMemo: string;
  paidMenuIds: string[];
  /** 입금 대기 중인 주문 */
  pending: RawLunchOrderState | null;
  /** 입금 확인 완료된 최신 주문 */
  confirmed: RawLunchOrderState | null;
  changeRequests: LunchChangeThread[];
  bankInfo: string | null;
  guideText: string | null;
};

/** count = 신청한 날 수(옛 앱용), mealCount = 도시락 수(식사 구분이 생긴 서버부터) */
export type SaveLunchOrderResponse = { count: number; mealCount?: number };

// ─── 화면용 값 — 식사와 원래 메뉴 이름이 항상 있고, 옛 앱 표시용 name 은 뺀다 ───

type WithMeal<T extends RawMealFields> = Omit<T, keyof RawMealFields> & { meal: LunchMeal; menuName: string };

export type LunchMenu = WithMeal<RawLunchMenu>;
export type LunchOrderLine = WithMeal<RawLunchOrderLine>;
export type LunchOrderState = Omit<RawLunchOrderState, 'items'> & { items: LunchOrderLine[] };
/** 화면이 쓰는 도시락 상태 — normalizeLunch 를 거친 값 */
export type LunchData = Omit<LunchResponse, 'menus' | 'pending' | 'confirmed'> & {
  menus: LunchMenu[];
  pending: LunchOrderState | null;
  confirmed: LunchOrderState | null;
};

/** 옛 서버(식사 구분 없음)면 중식으로, 메뉴 이름은 name 으로 채운다 */
function withMeal<T extends RawMealFields>({ name, meal, menuName, ...rest }: T): WithMeal<T> {
  return { ...rest, meal: meal ?? 'LUNCH', menuName: menuName ?? name };
}

export function normalizeLunch(raw: LunchResponse): LunchData {
  const order = (o: RawLunchOrderState | null) => o && { ...o, items: o.items.map(withMeal) };
  return { ...raw, menus: raw.menus.map(withMeal), pending: order(raw.pending), confirmed: order(raw.confirmed) };
}

/** 저장 결과의 도시락 수 — 옛 서버는 mealCount 가 없어 신청한 날 수(count)로 대신한다 */
export function savedMealCount(res: SaveLunchOrderResponse) {
  return res.mealCount ?? res.count;
}

/**
 * 운영진 배부 화면 — 식사별 명단(중식 → 석식). 응답 타입은 lib/api/staff-home.ts 의 StaffLunchResponse.
 * 옛 서버(meals 없음)는 그날 명단 하나(menu·items·summary)를 중식으로 본다. 메뉴 없는 날은 [].
 */
export function staffLunchMeals<Menu extends RawMealFields, Item, Summary>(res: {
  menu: Menu | null;
  items: Item[];
  summary: Summary;
  meals?: { meal: LunchMeal; menu: Menu; items: Item[]; summary: Summary }[];
}) {
  const meals =
    res.meals ??
    (res.menu ? [{ meal: 'LUNCH' as const, menu: res.menu, items: res.items, summary: res.summary }] : []);
  return meals.map((m) => ({ ...m, menu: withMeal(m.menu) }));
}

// ─── 역할별 어댑터 ───

/** 화면 틀 설정 — 데이터가 없어도(자녀 미연결 등) 그릴 수 있는 부분 */
export type LunchFrameConfig = {
  /** 히스토리 없이 들어왔을 때 뒤로가기 목적지 */
  backFallback: string;
  /** 본문 위 자녀 칩 줄 (학부모 — 자녀가 둘 이상일 때만 그려짐) */
  childSwitcher: boolean;
};

export type LunchAdapter = LunchFrameConfig & {
  /** 신청 대상 식별 (자녀 id 등) — 바뀌면 선택·수정 상태를 새로 잡는다 */
  key: string;
  /** 학부모는 자녀 이름("홍길동 학생")을, 학생은 "내 도시락"을 머리글에 쓴다 */
  audience: 'parent' | 'student';
  saveOrder: (menuIds: string[], memo: string) => Promise<SaveLunchOrderResponse>;
  claimDeposit: () => Promise<unknown>;
  requestChange: (message: string) => Promise<unknown>;
};

/** 화면이 넘겨주는 조회 상태 — useMobileQuery · useChildQuery 모두 맞는 모양 */
export type LunchQuery = {
  data: LunchResponse | null;
  error: string | null;
  isLoading: boolean;
  isRefreshing: boolean;
  refresh: () => unknown;
  retry: () => unknown;
};

/** 머리글 제목 — 학부모 "홍길동 학생" · 학생 "내 도시락" */
export function lunchSubject(adapter: Pick<LunchAdapter, 'audience'>, data: Pick<LunchData, 'studentName'>) {
  return adapter.audience === 'parent' ? `${data.studentName} 학생` : '내 도시락';
}
