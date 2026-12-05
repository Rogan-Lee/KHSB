import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { requestStep } from "@/lib/parent-request-inbox";

const d = (ackedAt: string | null, result: object | null) => ({ ackedAt, result });
const T = "2026-12-05T05:00:00.000Z";
const R = { note: "단어 시험 통과" };

describe("parent request inbox", () => {
  it("가장 멀리 간 단계를 고른다 — 전달이 있으면 전달 쪽을 따른다", () => {
    expect(requestStep({ reply: null, deliveries: [] })).toBe("REQUESTED");
    expect(requestStep({ reply: { content: "답" }, deliveries: [] })).toBe("REPLIED");
    expect(requestStep({ reply: { content: "답" }, deliveries: [d(null, null)] })).toBe("DELIVERED");
    expect(requestStep({ reply: null, deliveries: [d(T, null)] })).toBe("ACKED");
    expect(requestStep({ reply: null, deliveries: [d(T, R)] })).toBe("RESULT");
    // 여러 번 전달했으면 모두 끝나야 끝난 것이다
    expect(requestStep({ reply: null, deliveries: [d(T, R), d(T, null)] })).toBe("ACKED");
    expect(requestStep({ reply: null, deliveries: [d(T, R), d(null, null)] })).toBe("DELIVERED");
  });
});
