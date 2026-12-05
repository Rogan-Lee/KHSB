import { z } from "zod";

import { loadLunchStateForStudent, type LunchOrderState, type LunchStudentState } from "@/lib/lunch-data";
import { withLegacyLunchName } from "@/lib/lunch-meal";
import {
  claimLunchDepositForStudent,
  requestLunchChangeForStudent,
  submitLunchOrderForStudent,
} from "@/lib/lunch-order-core";
import { parseMobileBody, type ParentChildRef } from "@/lib/mobile-parent-services";

// 학부모 앱 — 도시락 신청. 웹 /meal/[token] 폼과 같은 상태·규칙(lunch-data, lunch-order-core 공용).
// 학생 매직링크 토큰은 절대 쓰지 않는다: 인증은 라우트의 requireParentChild(ParentLink).

const VIA_APP = " (학부모 앱)";

const orderSchema = z.object({
  // 62일 × 2식(중식·석식)
  menuIds: z.array(z.string().trim().min(1).max(64)).max(124, "한 번에 신청할 수 있는 날짜를 넘었어요"),
  memo: z.string().max(300, "요청사항은 300자까지 쓸 수 있어요").optional().nullable(),
});

const changeSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "변경 요청 내용을 입력해 주세요")
    .max(500, "변경 요청은 500자까지 쓸 수 있어요"),
});

/**
 * 앱용 도시락 상태 (학부모·학생 공용) — 웹과 같은 상태에 메뉴·주문 줄마다 `menuName` 을 더한다.
 * `meal`·`menuName` 이 새 필드. `name` 은 옛 앱 표시용이라 석식이면 "[석식] " 이 붙는다 (withLegacyLunchName).
 */
export function toMobileLunchState(state: LunchStudentState) {
  const order = (o: LunchOrderState | null) => o && { ...o, items: o.items.map(withLegacyLunchName) };
  return {
    ...state,
    menus: state.menus.map(withLegacyLunchName),
    pending: order(state.pending),
    confirmed: order(state.confirmed),
  };
}

export async function getParentLunch(child: ParentChildRef) {
  const state = await loadLunchStateForStudent(child.id);
  return { studentName: child.name, ...toMobileLunchState(state) };
}

export async function saveParentLunchOrder(child: ParentChildRef, input: unknown) {
  const body = parseMobileBody(orderSchema, input);
  return submitLunchOrderForStudent(child.id, {
    menuIds: [...new Set(body.menuIds)],
    memo: body.memo ?? undefined,
  });
}

export async function claimParentLunchDeposit(child: ParentChildRef) {
  return claimLunchDepositForStudent(child, VIA_APP);
}

export async function requestParentLunchChange(child: ParentChildRef, input: unknown) {
  const body = parseMobileBody(changeSchema, input);
  return requestLunchChangeForStudent(child, body.message, VIA_APP);
}
