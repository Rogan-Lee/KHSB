import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: vi.fn((ops: unknown[]) => Promise.all(ops)),
    familyChat: { findUnique: vi.fn(), update: vi.fn() },
    familyChatMessage: { create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    familyChatRead: { findUnique: vi.fn(), upsert: vi.fn() },
    parentLink: { findUnique: vi.fn() },
    student: { findUnique: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/mobile-push", () => ({ sendMobilePush: vi.fn() }));
vi.mock("@/lib/safety", () => ({ getBlockedKeys: vi.fn() }));
vi.mock("@/lib/slack", () => ({ notifySlack: vi.fn() }));
vi.mock("@vercel/blob", () => ({ del: vi.fn() }));
vi.mock("@/lib/inquiry-reply-ai", () => ({ draftInquiryReply: vi.fn(), getInquiryAiSettings: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { getBlockedKeys } from "@/lib/safety";
import {
  autoReplyFamilyMessage,
  getFamilyThread,
  parentDisplayName,
  postFamilySystemMessage,
  sendFamilyMessage,
} from "@/lib/family-chat";
import { draftInquiryReply, getInquiryAiSettings } from "@/lib/inquiry-reply-ai";

const chat = { id: "fc-1", studentId: "s-1", lastMessageAt: null, familyMessageAt: null, staffReadAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.familyChat.findUnique).mockResolvedValue(chat as never);
  vi.mocked(prisma.familyChatMessage.create).mockResolvedValue({ id: "m-1" } as never);
  vi.mocked(prisma.student.findUnique).mockResolvedValue(null);
  vi.mocked(getBlockedKeys).mockResolvedValue(new Set());
});

describe("sendFamilyMessage", () => {
  it("parent message marks the room unread for staff and read for the sender", async () => {
    vi.mocked(prisma.parentLink.findUnique).mockResolvedValue({ relation: "모", authUser: { name: "김OO" } } as never);

    await sendFamilyMessage("s-1", { kind: "PARENT", id: "auth-1" }, { content: " 늦어요 " });

    expect(prisma.familyChatMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ senderName: "어머니", content: "늦어요" }) }),
    );
    const update = vi.mocked(prisma.familyChat.update).mock.calls[0][0];
    expect(update.data).toHaveProperty("familyMessageAt");
    expect(update.data).not.toHaveProperty("staffReadAt");
    expect(prisma.familyChatRead.upsert).toHaveBeenCalled();
  });

  it("staff message counts as staff having read it, without touching the unread marker", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ name: "이멘토", role: "MENTOR" } as never);

    await sendFamilyMessage("s-1", { kind: "STAFF", id: "u-1" }, { content: "확인했어요" });

    const update = vi.mocked(prisma.familyChat.update).mock.calls[0][0];
    expect(update.data).toHaveProperty("staffReadAt");
    expect(update.data).not.toHaveProperty("familyMessageAt");
    expect(prisma.familyChatRead.upsert).not.toHaveBeenCalled();
  });

  it("refuses an empty message and parents of other children", async () => {
    await expect(sendFamilyMessage("s-1", { kind: "STAFF", id: "u-1" }, { content: "  " })).rejects.toMatchObject({
      status: 400,
    });
    vi.mocked(prisma.parentLink.findUnique).mockResolvedValue(null);
    await expect(sendFamilyMessage("s-1", { kind: "PARENT", id: "auth-9" }, { content: "안녕하세요" })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("getFamilyThread", () => {
  it("hides authors I blocked but keeps automatic notices", async () => {
    vi.mocked(getBlockedKeys).mockResolvedValue(new Set(["STAFF:u-2"]));
    const at = new Date("2026-11-13T00:00:00Z");
    vi.mocked(prisma.familyChatMessage.findMany).mockResolvedValue([
      { id: "a", senderKind: "STAFF", senderId: "u-2", senderName: "x", content: "", attachments: [], createdAt: at },
      { id: "b", senderKind: "SYSTEM", senderId: null, senderName: "자동 알림", content: "입실", attachments: [], createdAt: at },
    ] as never);

    const thread = await getFamilyThread("s-1", { kind: "PARENT", id: "auth-1" });

    expect(thread.messages.map((m) => m.id)).toEqual(["b"]);
  });

  it("shows notices posted under the director's name as a staff bubble, old ones as a system line", async () => {
    const at = new Date("2026-12-05T00:00:00Z");
    const content = "[입실 안내]\n\n김학생 학생이 13:02에 입실했습니다.";
    const base = { senderKind: "SYSTEM", senderId: null, content, attachments: [], createdAt: at };
    vi.mocked(prisma.familyChatMessage.findMany).mockResolvedValue([
      { ...base, id: "new", senderName: "김OO 원장" },
      { ...base, id: "old", senderName: "자동 알림" },
    ] as never);

    const forParent = await getFamilyThread("s-1", { kind: "PARENT", id: "auth-1" });
    // findMany 는 최신순 → 화면은 오래된 글부터
    expect(forParent.messages.map((m) => [m.id, m.senderKind, m.senderName, m.mine])).toEqual([
      ["old", "SYSTEM", "자동 알림", false],
      ["new", "STAFF", "김OO 원장", false],
    ]);

    expect(forParent.messages.map((m) => m.card?.layout ?? null)).toEqual([null, "compact"]);

    const forStaff = await getFamilyThread("s-1", { kind: "STAFF", id: "u-1" });
    expect(forStaff.messages[1]).toMatchObject({ senderKind: "STAFF", senderName: "김OO 원장 · 자동" });
  });

  it("marks only the character's own messages as ai (not staff, not notices under the director's name)", async () => {
    const base = { content: "x", attachments: [], createdAt: new Date("2026-12-05T00:00:00Z") };
    vi.mocked(prisma.familyChatMessage.findMany).mockResolvedValue([
      { ...base, id: "char", senderKind: "STAFF", senderId: null, senderName: "강한이 · AI" },
      { ...base, id: "staff", senderKind: "STAFF", senderId: "u-2", senderName: "이멘토" },
      { ...base, id: "notice", senderKind: "SYSTEM", senderId: null, senderName: "김OO 원장" },
    ] as never);

    const thread = await getFamilyThread("s-1", { kind: "PARENT", id: "auth-1" });

    expect(thread.messages.filter((m) => m.ai).map((m) => m.id)).toEqual(["char"]);
  });
});

describe("postFamilySystemMessage", () => {
  it("stores the notice as SYSTEM under the active director's name, without touching unread markers", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ name: "김OO", role: "DIRECTOR" } as never);

    await postFamilySystemMessage("s-1", "입실했습니다");

    // 실제 학생 방 — 재직 중인 원장 가운데 데모 계정은 뺀다
    const where = vi.mocked(prisma.user.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({ role: "DIRECTOR", status: "ACTIVE" });
    expect(JSON.stringify(where)).toContain("review-demo-");
    expect(where).toHaveProperty("NOT");
    expect(prisma.familyChatMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ senderKind: "SYSTEM", senderName: "김OO 원장" }) }),
    );
    const update = vi.mocked(prisma.familyChat.update).mock.calls[0][0];
    expect(update.data).not.toHaveProperty("familyMessageAt");
    expect(update.data).not.toHaveProperty("staffReadAt");
  });

  it("uses only a demo director in a demo student's room", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue(null);

    await postFamilySystemMessage("review-demo-student-1", "입실했습니다");

    const where = vi.mocked(prisma.user.findFirst).mock.calls[0][0]?.where;
    expect(where).toHaveProperty("OR");
    expect(where).not.toHaveProperty("NOT");
  });

  it("falls back to the plain automatic notice when there is no director account", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue(null);

    await postFamilySystemMessage("s-1", "입실했습니다");

    expect(prisma.familyChatMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ senderName: "자동 알림" }) }),
    );
  });
});

it("parentDisplayName maps relation shorthand", () => {
  expect(parentDisplayName("부", "김OO")).toBe("아버지");
  expect(parentDisplayName(null, "김OO")).toBe("김OO");
});

describe("autoReplyFamilyMessage", () => {
  const on = { enabled: true, autoReply: true, name: "강한이 · AI", guide: "주말 09:00~22:00" };
  const HANDOFF = "담당 선생님께 전달했어요. 확인하고 답변드릴게요.";
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
  const answer = (a: { reply: string; auto: boolean }) => ({ ...a, handoff: !a.auto, evidence: "", sources: [], searched: [] });
  const ask = (id: string) => ({ id, senderKind: "PARENT", senderId: "auth-1", content: "주말에는 몇 시까지 하나요?", createdAt: new Date() });
  // findMany 는 최신순으로 돌려준다
  const thread = (...rows: object[]) => vi.mocked(prisma.familyChatMessage.findMany).mockResolvedValueOnce(rows as never);
  const posted = () => vi.mocked(prisma.familyChatMessage.create).mock.calls.map((c) => c[0].data);

  beforeEach(() => {
    vi.mocked(getInquiryAiSettings).mockResolvedValue(on);
    vi.mocked(prisma.familyChatMessage.findMany).mockResolvedValue([ask("q-1")] as never);
    vi.mocked(prisma.familyChatMessage.count).mockResolvedValue(0);
    vi.mocked(prisma.familyChatMessage.findFirst).mockResolvedValue({ id: "q-1" } as never);
    vi.mocked(draftInquiryReply).mockResolvedValue(answer({ reply: "주말은 22:00까지 열어요.", auto: true }));
  });

  it("시설 안내에 답이 있으면 정해 둔 이름으로 답하고 운영진 미확인은 그대로 둔다", async () => {
    await autoReplyFamilyMessage("s-1", "q-1");

    expect(posted()).toEqual([
      expect.objectContaining({ senderKind: "STAFF", senderName: "강한이 · AI", content: "주말은 22:00까지 열어요." }),
    ]);
    expect(posted()[0]).not.toHaveProperty("senderId");
    expect(vi.mocked(prisma.familyChat.update).mock.calls[0][0].data).not.toHaveProperty("staffReadAt");
  });

  it("운영진이 답해야 하는 문의는 넘겼다고 알리고, 운영진이 답할 때까지 다시 나서지 않는다", async () => {
    vi.mocked(draftInquiryReply).mockResolvedValueOnce(answer({ reply: "확인 후 안내드리겠습니다.", auto: false }));
    await autoReplyFamilyMessage("s-1", "q-1");
    expect(posted().map((d) => d.content)).toEqual([HANDOFF]);

    // 넘긴 뒤 가족이 글을 더 써도 가만히 있는다
    vi.mocked(draftInquiryReply).mockClear();
    thread(ask("q-2"), { id: "a-1", senderKind: "STAFF", senderId: null, content: HANDOFF, createdAt: minutesAgo(1) }, ask("q-1"));
    await autoReplyFamilyMessage("s-1", "q-2");
    expect(draftInquiryReply).not.toHaveBeenCalled();
    expect(posted()).toHaveLength(1);
  });

  it("운영진이 대화 중이면 끼어들지 않고, 한참 지난 뒤의 새 문의에는 다시 응대한다", async () => {
    const staff = (at: Date) => ({ id: "st-1", senderKind: "STAFF", senderId: "u-1", content: "내일 상담 몇 시가 좋으세요?", createdAt: at });
    thread(ask("q-1"), staff(minutesAgo(5)));
    await autoReplyFamilyMessage("s-1", "q-1");
    expect(draftInquiryReply).not.toHaveBeenCalled();

    thread(ask("q-1"), staff(minutesAgo(120)));
    await autoReplyFamilyMessage("s-1", "q-1");
    expect(posted()).toHaveLength(1);
  });

  it("꺼져 있거나, 답이 필요 없는 글이거나, 그사이 새 글이 왔으면 아무것도 남기지 않는다", async () => {
    vi.mocked(getInquiryAiSettings).mockResolvedValueOnce({ ...on, autoReply: false });
    await autoReplyFamilyMessage("s-1", "q-1");
    expect(draftInquiryReply).not.toHaveBeenCalled();

    // "네 감사합니다" 같은 글 — AI 가 답할 것이 없다고 본다
    vi.mocked(draftInquiryReply).mockResolvedValueOnce(null);
    await autoReplyFamilyMessage("s-1", "q-1");

    vi.mocked(prisma.familyChatMessage.findFirst).mockResolvedValueOnce({ id: "staff-1" } as never);
    await autoReplyFamilyMessage("s-1", "q-1");

    expect(posted()).toHaveLength(0);
  });
});
