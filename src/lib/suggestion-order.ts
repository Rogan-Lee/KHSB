// 학생 건의사항 — 직원 화면(/suggestions)의 구획과 순서.
import type { SuggestionStatus } from "@/generated/prisma/enums";

type Row = { status: SuggestionStatus; createdAt: string; handledAt: string | null };

/** 끝난 상태 — 반영완료·보류. 접수·검토중은 아직 처리할 것이다. */
export function isClosedSuggestion(status: SuggestionStatus): boolean {
  return status === "REFLECTED" || status === "DECLINED";
}

/**
 * 처리할 것: 접수가 먼저, 그다음 검토중. 각각 오래 기다린 순.
 * 끝난 것: 최근에 처리한 순(처리 시각이 없으면 접수 시각).
 * 시각은 ISO 문자열이라 문자열 비교가 곧 시간 비교다.
 */
export function splitSuggestions<T extends Row>(rows: T[]): { open: T[]; done: T[] } {
  const open = rows
    .filter((r) => !isClosedSuggestion(r.status))
    .sort(
      (a, b) =>
        Number(a.status !== "RECEIVED") - Number(b.status !== "RECEIVED") || a.createdAt.localeCompare(b.createdAt),
    );
  const done = rows
    .filter((r) => isClosedSuggestion(r.status))
    .sort((a, b) => (b.handledAt ?? b.createdAt).localeCompare(a.handledAt ?? a.createdAt));
  return { open, done };
}
