import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  mentoring: { findUnique: vi.fn() },
  mentoringRecordingSegment: { findMany: vi.fn(), update: vi.fn() },
  student: { findMany: vi.fn() },
  aiTransferLog: { create: vi.fn() },
}));
const sent = vi.hoisted(() => ({ body: null as null | { messages: { content: string }[] } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("groq-sdk", () => ({
  toFile: vi.fn(),
  default: class {
    chat = {
      completions: {
        create: async (body: never) => {
          sent.body = body;
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    content: "- 학생A가 수학 기출 30문제를 다 풂",
                    improvements: "",
                    weaknesses: "",
                    nextGoals: "- 학생A는 영어 단어를 다시 채우기로 함",
                  }),
                },
              },
            ],
          };
        },
      },
    };
  },
}));

import { auth } from "@/lib/auth";
import { draftMentoringFromRecording } from "@/actions/mentoring-recording";
import { mockSession } from "./_helpers";

beforeEach(() => {
  vi.clearAllMocks();
  sent.body = null;
  db.mentoring.findUnique.mockResolvedValue({
    mentorId: "mentor-1",
    studentId: "s1",
    student: { name: "김지훈", grade: "고3" },
    mentor: { name: "박서준" },
  });
  db.mentoringRecordingSegment.findMany.mockResolvedValue([
    {
      id: "seg1",
      url: "https://store.private.blob.vercel-storage.com/a.webm",
      mimeType: "audio/webm",
      transcript:
        "지훈아, 수학 기출 30문제는 다 풀었어? 네, 최유나랑 같이 풀었어요. 연락처는 010-1234-5678이에요. 병원 다녀오느라 영어 단어는 못 했어요.",
      recordedById: "mentor-1",
    },
  ]);
  db.student.findMany.mockResolvedValue([{ name: "최유나" }]);
  db.aiTransferLog.create.mockResolvedValue({});
});

describe("draftMentoringFromRecording", () => {
  it("이름·연락처·민감 문장을 가리고 보내고, 초안에서는 이름을 되돌리고, 전송 이력을 남긴다", async () => {
    vi.mocked(auth).mockResolvedValue(mockSession({ id: "mentor-1", role: "MENTOR", name: "박서준" }));

    const result = await draftMentoringFromRecording("m1", "take-1");

    const sentText = sent.body!.messages.map((m) => m.content).join("\n");
    for (const secret of ["김지훈", "지훈", "박서준", "최유나", "010-1234-5678", "병원"]) {
      expect(sentText).not.toContain(secret);
    }
    expect(sentText).toContain("학생A");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.draft.content).toContain("김지훈");
    expect(result.draft.nextGoals).toContain("김지훈");
    expect(JSON.stringify(result.draft)).not.toContain("학생A");

    expect(db.aiTransferLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        feature: "멘토링 녹음 초안",
        studentId: "s1",
        actorId: "mentor-1",
        ok: true,
      }),
    });
  });

  it("녹음을 들을 수 없는 직원은 초안을 만들 수 없고 아무것도 보내지 않는다", async () => {
    vi.mocked(auth).mockResolvedValue(mockSession({ id: "mentor-2", role: "MENTOR", name: "다른멘토" }));

    await expect(draftMentoringFromRecording("m1", "take-1")).rejects.toThrow("Forbidden");
    expect(sent.body).toBeNull();
    expect(db.aiTransferLog.create).not.toHaveBeenCalled();
  });
});
