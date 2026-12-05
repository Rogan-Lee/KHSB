"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { clearBellStatus, newBellToken, updateBellDeviceSettings, type BellDeviceSettings } from "@/lib/bell-device";
import { requireStaff } from "@/lib/roles";

/** 서버 시각(ms) — 종소리 화면이 기기 시계가 틀려도 제시각에 울리도록 맞춰 보는 용도 */
export async function getServerNow(): Promise<number> {
  const session = await auth();
  if (!session) throw new Error("Unauthorized");
  requireStaff(session.user.role);
  return Date.now();
}

async function requireStaffSession() {
  const session = await auth();
  if (!session) throw new Error("Unauthorized");
  requireStaff(session.user.role);
}

/** 종소리 PC 의 설정 저장 (직원). PC 는 다음 확인(1분 안)에 받아 간다 */
export async function saveBellDevice(
  patch: Partial<Pick<BellDeviceSettings, "enabled" | "start" | "end" | "volume" | "keepAwake" | "startSound" | "endSound" | "repeat">>,
): Promise<void> {
  await requireStaffSession();
  const clean: typeof patch = {};
  for (const key of ["enabled", "start", "end", "keepAwake"] as const) {
    if (typeof patch[key] === "boolean") clean[key] = patch[key];
  }
  // 범위(음량 0~100, 반복 1~5)는 저장할 때 맞춰진다(parseBellDeviceSettings)
  for (const key of ["volume", "repeat"] as const) {
    if (typeof patch[key] === "number") clean[key] = patch[key];
  }
  // 없는 음원 id 는 저장할 때 기본 음원으로 바뀐다(parseBellDeviceSettings)
  for (const key of ["startSound", "endSound"] as const) {
    if (typeof patch[key] === "string") clean[key] = patch[key];
  }
  await updateBellDeviceSettings((current) => ({ ...current, ...clean }));
  revalidatePath("/bell");
}

/** "울려 보기" — PC 가 다음 확인 때 시작종을 한 번 울린다 (직원) */
export async function requestBellTest(): Promise<{ nonce: number }> {
  await requireStaffSession();
  const next = await updateBellDeviceSettings((current) => {
    if (!current.tokenHash) throw new Error("먼저 종소리 PC 를 연결해 주세요");
    return { ...current, testNonce: Date.now() };
  });
  revalidatePath("/bell");
  return { nonce: next.testNonce ?? 0 };
}

/**
 * 종소리 PC 연결용 토큰 발급 (직원). 토큰 원문은 여기서 한 번만 돌려준다 — 설치 명령에 넣어 보여 준다.
 * 다시 발급하면 예전 토큰은 못 쓰게 된다(예전 PC 는 받아 둔 시간표로 며칠 울리다 멈춘다).
 */
export async function issueBellDeviceToken(): Promise<{ token: string }> {
  await requireStaffSession();
  const { token, tokenHash } = newBellToken();
  await updateBellDeviceSettings((current) => ({ ...current, tokenHash, testNonce: null }));
  await clearBellStatus();
  revalidatePath("/bell");
  return { token };
}
