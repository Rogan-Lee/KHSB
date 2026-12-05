import { describe, expect, it } from "vitest";

import { compareOpenTodos } from "@/lib/todo-order";

const todo = (id: string, dueDate: string | null, priority = "NORMAL", createdAt = "2026-12-01") => ({
  id,
  dueDate,
  priority,
  createdAt,
});

describe("compareOpenTodos", () => {
  it("기한이 가까운 순 — 우선순위가 높아도 기한이 먼 일은 뒤로, 기한 없는 일은 맨 아래", () => {
    const rows = [
      todo("없음-긴급", null, "URGENT"),
      todo("다음주-긴급", "2026-12-12", "URGENT"),
      todo("내일-낮음", "2026-12-06", "LOW"),
      todo("지남-보통", "2026-12-01", "NORMAL"),
    ];
    expect(rows.sort(compareOpenTodos).map((t) => t.id)).toEqual([
      "지남-보통",
      "내일-낮음",
      "다음주-긴급",
      "없음-긴급",
    ]);
  });

  it("기한이 같으면(둘 다 없을 때 포함) 우선순위, 그다음 최근 등록 순", () => {
    const rows = [
      todo("보통-옛", "2026-12-06", "NORMAL", "2026-11-01"),
      todo("보통-새", "2026-12-06", "NORMAL", "2026-12-03"),
      todo("긴급", "2026-12-06", "URGENT"),
      todo("없음-낮음", null, "LOW"),
      todo("없음-높음", null, "HIGH"),
    ];
    expect(rows.sort(compareOpenTodos).map((t) => t.id)).toEqual([
      "긴급",
      "보통-새",
      "보통-옛",
      "없음-높음",
      "없음-낮음",
    ]);
  });
});
