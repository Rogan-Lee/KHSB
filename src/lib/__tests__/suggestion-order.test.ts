import { describe, expect, it } from "vitest";

import { splitSuggestions } from "@/lib/suggestion-order";
import type { SuggestionStatus } from "@/generated/prisma/enums";

const row = (id: string, status: SuggestionStatus, createdAt: string, handledAt: string | null = null) => ({
  id,
  status,
  createdAt: `${createdAt}T00:00:00.000Z`,
  handledAt: handledAt && `${handledAt}T00:00:00.000Z`,
});

describe("splitSuggestions", () => {
  const { open, done } = splitSuggestions([
    row("검토중-옛", "REVIEWING", "2026-10-01", "2026-10-02"),
    row("접수-새", "RECEIVED", "2026-12-04"),
    row("반영-옛처리", "REFLECTED", "2026-11-20", "2026-11-21"),
    row("접수-옛", "RECEIVED", "2026-11-30"),
    row("보류-새처리", "DECLINED", "2026-09-01", "2026-12-03"),
    row("반영-처리시각없음", "REFLECTED", "2026-11-25"),
  ]);

  it("처리할 것 — 접수 먼저, 그다음 검토중. 각각 오래 기다린 순", () => {
    expect(open.map((r) => r.id)).toEqual(["접수-옛", "접수-새", "검토중-옛"]);
  });

  it("끝난 것 — 반영완료·보류를 최근에 처리한 순으로", () => {
    expect(done.map((r) => r.id)).toEqual(["보류-새처리", "반영-처리시각없음", "반영-옛처리"]);
  });
});
