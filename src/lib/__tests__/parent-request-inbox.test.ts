import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { studentInstruction: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { confirmInstructionDone, requestStep } from "@/lib/parent-request-inbox";

const d = (ackedAt: string | null, doneAt: string | null) => ({ ackedAt, doneAt });
const T = "2026-12-05T05:00:00.000Z";

describe("parent request inbox", () => {
  it("가장 멀리 간 단계를 고른다 — 전달이 있으면 전달 쪽을 따른다", () => {
    expect(requestStep({ reply: null, deliveries: [] })).toBe("REQUESTED");
    expect(requestStep({ reply: { content: "답" }, deliveries: [] })).toBe("REPLIED");
    expect(requestStep({ reply: { content: "답" }, deliveries: [d(null, null)] })).toBe("DELIVERED");
    expect(requestStep({ reply: null, deliveries: [d(T, null)] })).toBe("ACKED");
    expect(requestStep({ reply: null, deliveries: [d(T, T)] })).toBe("DONE");
    // 여러 번 전달했으면 모두 끝나야 끝난 것이다
    expect(requestStep({ reply: null, deliveries: [d(T, T), d(T, null)] })).toBe("ACKED");
    expect(requestStep({ reply: null, deliveries: [d(T, T), d(null, null)] })).toBe("DELIVERED");
  });

  describe("confirmInstructionDone", () => {
    const staff = { id: "u-1", name: " 김멘토 " };
    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(prisma.studentInstruction.findUnique).mockResolvedValue({ studentId: "s-1", sentAt: new Date() } as never);
    });

    it("확인한 사람과 메모를 남기고, 되돌리면 지운다", async () => {
      await expect(confirmInstructionDone(staff, { id: "i-1", note: " 단어 시험 통과 " })).resolves.toEqual({ studentId: "s-1" });
      expect(vi.mocked(prisma.studentInstruction.update).mock.calls[0][0].data).toMatchObject({
        doneAt: expect.any(Date),
        doneByName: "김멘토",
        doneNote: "단어 시험 통과",
      });

      await confirmInstructionDone(staff, { id: "i-1", undo: true });
      expect(vi.mocked(prisma.studentInstruction.update).mock.calls[1][0].data).toEqual({ doneAt: null, doneByName: null, doneNote: null });
    });

    it("아직 전달하지 않은 초안이나 긴 메모는 받지 않는다", async () => {
      vi.mocked(prisma.studentInstruction.findUnique).mockResolvedValueOnce({ studentId: "s-1", sentAt: null } as never);
      await expect(confirmInstructionDone(staff, { id: "draft" })).rejects.toMatchObject({ status: 404 });
      await expect(confirmInstructionDone(staff, { id: "i-1", note: "가".repeat(201) })).rejects.toMatchObject({ status: 400 });
      expect(prisma.studentInstruction.update).not.toHaveBeenCalled();
    });
  });
});
