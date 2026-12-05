import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: vi.fn((ops: unknown[]) => Promise.all(ops)),
    communication: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    parentLink: { findMany: vi.fn(), findUnique: vi.fn() },
    student: { findUnique: vi.fn() },
    studentInstruction: {
      create: vi.fn(),
      deleteMany: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));
vi.mock("@/lib/mobile-push", () => ({
  notifyAssignedStaffOfParentRequest: vi.fn(),
  runAfterResponse: vi.fn((task: () => Promise<unknown>) => task()),
  sendMobilePush: vi.fn(),
}));

import { runAfterResponse, sendMobilePush } from "@/lib/mobile-push";
import { prisma } from "@/lib/prisma";
import {
  ackInstruction,
  createPastedRequest,
  draftInstructionFromRequest,
  listInstructionsForStudent,
  mentionsParent,
  parseAiInstruction,
  recordInstructionResult,
  recordParentReply,
  sendInstruction,
} from "@/lib/student-instructions";

const sentRow = {
  id: "i-1",
  content: "오늘부터 수학 문제집을 하루 1시간 더 풀어 봐요.",
  sentByName: "김조교",
  sentAt: new Date("2026-11-16T10:00:00Z"),
  ackedAt: null,
  createdAt: new Date("2026-11-16T09:00:00Z"),
  resultNote: null,
  resultAt: null,
  resultByName: null,
  replySentText: null,
  replySentAt: null,
  replySentByName: null,
  student: { id: "s-1", name: "학생", grade: "고2" },
  communication: {
    id: "c-1",
    content: "[학습] 수학 더 시켜 주세요",
    createdAt: new Date(),
    createdById: "parent-auth-1",
    createdByName: "어머니",
    requesterId: null,
    channel: null,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.student.findUnique).mockResolvedValue({ id: "s-1" } as never);
  vi.mocked(prisma.studentInstruction.create).mockResolvedValue(sentRow as never);
  vi.mocked(prisma.parentLink.findMany).mockResolvedValue([]);
});

describe("AI 초안 걸러내기", () => {
  it("학부모를 떠올리게 하는 말을 잡는다", () => {
    expect(mentionsParent("부모님이 걱정하셔서 수학을 더 하자")).toBe(true);
    expect(mentionsParent("어머님 말씀대로")).toBe(true);
    expect(mentionsParent("오늘부터 수학 1시간 더 해요")).toBe(false);
  });

  it("JSON 응답에서 지시만 꺼내고, 학부모 언급·빈 값·깨진 응답은 버린다", () => {
    expect(parseAiInstruction('{"instruction": " 영어 단어 30개씩 외워요 "}')).toBe("영어 단어 30개씩 외워요");
    expect(parseAiInstruction('```json\n{"instruction":"쉬는 시간을 10분으로 줄여요"}\n```')).toBe(
      "쉬는 시간을 10분으로 줄여요",
    );
    expect(parseAiInstruction('{"instruction": null}')).toBeNull();
    expect(parseAiInstruction('{"instruction": "엄마가 수학 더 하래요"}')).toBeNull();
    expect(parseAiInstruction("모르겠어요")).toBeNull();
    expect(parseAiInstruction(undefined)).toBeNull();
  });
});

describe("학생에게는 학부모 요청을 숨긴다", () => {
  it("학생 목록 조회는 원본 요청(communication)을 읽지 않고 내보내지도 않는다", async () => {
    vi.mocked(prisma.studentInstruction.findMany).mockResolvedValue([sentRow] as never);
    const result = await listInstructionsForStudent("s-1");

    const query = vi.mocked(prisma.studentInstruction.findMany).mock.calls[0][0]!;
    expect(query.select).not.toHaveProperty("communication");
    expect(query.where).toMatchObject({ studentId: "s-1", sentAt: { not: null } });
    expect(Object.keys(result.items[0]).sort()).toEqual(["ackedAt", "content", "id", "sentAt", "sentByName"]);
    expect(JSON.stringify(result)).not.toContain("수학 더 시켜");
    expect(result.unacked).toBe(1);
  });
});

describe("지시 보내기", () => {
  it("다른 학생의 학부모 요청에는 붙일 수 없다", async () => {
    vi.mocked(prisma.communication.findFirst).mockResolvedValue(null);
    await expect(
      sendInstruction({ id: "u-1", name: "김조교" }, { studentId: "s-1", content: "수학 더 해요", requestId: "c-9" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(vi.mocked(prisma.communication.findFirst).mock.calls[0][0]).toMatchObject({
      where: { id: "c-9", studentId: "s-1", type: "PARENT_REQUEST" },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("학부모 요청에서 보내면 요청을 확인 처리하고 남은 초안을 지우며, 요청한 학부모에게 알릴 정보를 돌려준다", async () => {
    vi.mocked(prisma.communication.findFirst).mockResolvedValue({
      createdById: "parent-auth-1",
      requesterId: null,
      content: "[학습] 수학 더 시켜 주세요",
    } as never);
    const { push } = await sendInstruction(
      { id: "u-1", name: " 김조교 " },
      { studentId: "s-1", content: " 수학 1시간 더 해요 ", requestId: "c-1" },
    );

    expect(prisma.communication.updateMany).toHaveBeenCalledWith({
      where: { id: "c-1", isChecked: false },
      data: { isChecked: true, checkedAt: expect.any(Date) },
    });
    expect(prisma.studentInstruction.deleteMany).toHaveBeenCalledWith({
      where: { communicationId: "c-1", sentAt: null },
    });
    expect(push).toEqual({
      studentId: "s-1",
      content: "수학 1시간 더 해요",
      sentByName: "김조교",
      requesterId: "parent-auth-1",
      guidance: false,
    });
  });

  it("운영진이 대신 등록한 지도 요청이면 고른 학부모에게 알리고, 앱에 연결된 학부모인지와 답장 글을 돌려준다", async () => {
    vi.mocked(prisma.communication.findFirst).mockResolvedValue({
      createdById: "staff-1",
      requesterId: "parent-auth-2",
      content: "[지도 요청] 폰 좀 덜 보게 해 주세요",
    } as never);
    vi.mocked(prisma.studentInstruction.create).mockResolvedValue({
      ...sentRow,
      communication: { ...sentRow.communication, createdById: "staff-1", requesterId: "parent-auth-2", channel: "KAKAO" },
    } as never);
    vi.mocked(prisma.parentLink.findMany).mockResolvedValue([{ authUserId: "parent-auth-2", studentId: "s-1" }] as never);

    const { item, push } = await sendInstruction(
      { id: "u-1", name: "김조교" },
      { studentId: "s-1", content: "자습 시간에는 휴대폰을 보관함에 넣어 둬요", requestId: "c-1" },
    );
    expect(push).toMatchObject({ requesterId: "parent-auth-2", guidance: true });
    expect(item.request).toMatchObject({ channel: "KAKAO", parentInApp: true });
    expect(item.replyText).toContain("학생 학생에게 아래와 같이 전달했습니다");
  });

  it("이미 보낸 초안은 다시 보낼 수 없다", async () => {
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue(null);
    await expect(
      sendInstruction({ id: "u-1" }, { studentId: "s-1", content: "수학 더 해요", draftId: "d-1" }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("학생 확인", () => {
  it("본인 지시가 아니면 404", async () => {
    vi.mocked(prisma.studentInstruction.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue(null);
    await expect(ackInstruction("s-2", "i-1")).rejects.toMatchObject({ status: 404 });
    expect(vi.mocked(prisma.studentInstruction.updateMany).mock.calls[0][0]).toMatchObject({
      where: { id: "i-1", studentId: "s-2", ackedAt: null },
    });
  });

  it("처음 확인하면 요청한 학부모에게 알리고, 다시 누르거나 학부모 요청이 아닌 지시면 알리지 않는다", async () => {
    const ackRow = { content: "수학 1시간 더 해요", studentId: "s-1", student: { name: "김학생" } };
    const afterTask = () => vi.mocked(runAfterResponse).mock.results.at(-1)!.value;

    vi.mocked(prisma.studentInstruction.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.studentInstruction.findUnique).mockResolvedValue({
      ...ackRow,
      communication: { createdById: "parent-auth-1", requesterId: null, content: "[지도 요청] 수학 더 시켜 주세요" },
    } as never);
    vi.mocked(prisma.parentLink.findUnique).mockResolvedValue({ authUserId: "parent-auth-1" } as never);
    await ackInstruction("s-1", "i-1");
    await afterTask();
    expect(sendMobilePush).toHaveBeenCalledWith(
      expect.objectContaining({
        authUserIds: ["parent-auth-1"],
        title: "요청하신 내용을 김학생 학생이 확인했어요",
        body: "수학 1시간 더 해요",
        // 예전 앱은 url(문의 목록)을 열고, 새 앱은 kind 를 보고 지도 요청 화면을 연다
        data: { url: "/(parent)/inquiries", kind: "guidance", audience: "parent", studentId: "s-1" },
      }),
    );

    // 운영진이 바로 보낸 지시 — 알릴 학부모가 없다
    vi.mocked(prisma.studentInstruction.findUnique).mockResolvedValue({ ...ackRow, communication: null } as never);
    await ackInstruction("s-1", "i-2");
    await afterTask();
    expect(sendMobilePush).toHaveBeenCalledTimes(1);

    // 이미 확인한 지시를 다시 누름
    vi.mocked(prisma.studentInstruction.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue({ id: "i-1" } as never);
    await ackInstruction("s-1", "i-1");
    expect(runAfterResponse).toHaveBeenCalledTimes(2);
  });
});

describe("붙여 넣어 등록", () => {
  it("카카오톡 머리말을 떼고 지도 요청으로 저장하며, 학생에게 연결되지 않은 학부모는 고를 수 없다", async () => {
    vi.mocked(prisma.parentLink.findUnique).mockResolvedValue(null);
    await expect(
      createPastedRequest(
        { id: "u-1", name: "김조교" },
        { studentId: "s-1", content: "폰 좀 덜 보게 해 주세요", channel: "KAKAO", requesterId: "parent-x" },
      ),
    ).rejects.toMatchObject({ status: 422 });
    // 심사용 데모 직원은 실제 학생 앞으로 등록할 수 없다
    await expect(
      createPastedRequest(
        { id: "review-demo-staff", name: "데모" },
        { studentId: "s-1", content: "폰 좀 덜 보게 해 주세요", channel: "KAKAO" },
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.communication.create).not.toHaveBeenCalled();

    vi.mocked(prisma.parentLink.findUnique).mockResolvedValue({ authUserId: "parent-auth-2" } as never);
    vi.mocked(prisma.communication.create).mockResolvedValue({ id: "c-9" } as never);
    // 초안 단계 — 요청을 못 찾아도 등록은 끝난다
    vi.mocked(prisma.communication.findFirst).mockResolvedValue(null);
    const created = await createPastedRequest(
      { id: "u-1", name: "김조교" },
      {
        studentId: "s-1",
        content: "[민준맘] [오후 3:02] 선생님 안녕하세요\n[민준맘] [오후 3:03] 폰 좀 덜 보게 해 주세요",
        channel: "KAKAO",
        requesterId: "parent-auth-2",
      },
    );
    expect(created).toEqual({ id: "c-9", studentId: "s-1", draft: null });
    expect(vi.mocked(prisma.communication.create).mock.calls[0][0].data).toEqual({
      studentId: "s-1",
      type: "PARENT_REQUEST",
      content: "[지도 요청] 선생님 안녕하세요\n폰 좀 덜 보게 해 주세요",
      createdById: "u-1",
      createdByName: "김조교",
      requesterId: "parent-auth-2",
      channel: "KAKAO",
    });
  });
});

describe("결과 남기기", () => {
  it("학부모 요청으로 보낸 지시만 남길 수 있고, 처음 남길 때만 요청한 학부모에게 알린다", async () => {
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue(null);
    await expect(
      recordInstructionResult({ id: "u-1", name: "김조교" }, "i-1", { note: "잘 지키고 있어요" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(vi.mocked(prisma.studentInstruction.findFirst).mock.calls[0][0]).toMatchObject({
      where: { id: "i-1", sentAt: { not: null }, communicationId: { not: null } },
    });

    const saved = { ...sentRow, resultNote: "이번 주 내내 단어 시험을 봤어요", resultAt: new Date(), resultByName: "김조교" };
    // 심사용 데모 직원은 실제 학생의 지시에 결과를 남길 수 없다
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue({ resultAt: null, studentId: "s-1" } as never);
    await expect(
      recordInstructionResult({ id: "review-demo-staff", name: "데모" }, "i-1", { note: "잘 지키고 있어요" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.studentInstruction.update).not.toHaveBeenCalled();

    vi.mocked(prisma.studentInstruction.update).mockResolvedValue(saved as never);
    vi.mocked(prisma.parentLink.findUnique).mockResolvedValue({ authUserId: "parent-auth-1" } as never);
    const item = await recordInstructionResult(
      { id: "u-1", name: " 김조교 " },
      "i-1",
      { note: " 이번 주 내내 단어 시험을 봤어요 " },
    );
    await vi.mocked(runAfterResponse).mock.results.at(-1)!.value;
    expect(vi.mocked(prisma.studentInstruction.update).mock.calls[0][0].data).toMatchObject({
      resultNote: "이번 주 내내 단어 시험을 봤어요",
      resultByName: "김조교",
    });
    expect(item.result).toMatchObject({ note: "이번 주 내내 단어 시험을 봤어요", byName: "김조교" });
    expect(item.replyText).toContain("이후 경과: 이번 주 내내 단어 시험을 봤어요");
    expect(sendMobilePush).toHaveBeenCalledWith(
      expect.objectContaining({ authUserIds: ["parent-auth-1"], body: "이번 주 내내 단어 시험을 봤어요" }),
    );

    // 고쳐 쓰기 — 다시 알리지 않는다
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue({ resultAt: new Date(), studentId: "s-1" } as never);
    await recordInstructionResult({ id: "u-1", name: "김조교" }, "i-1", { note: "고친 글이에요" });
    expect(sendMobilePush).toHaveBeenCalledTimes(1);
  });
});

describe("학부모에게 직접 보낸 답장 기록", () => {
  it("보낸 글·사람·시각을 남기고 앱 알림은 보내지 않는다. 기록하면 답장 보낼 때 표시가 꺼진다", async () => {
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue(null);
    await expect(recordParentReply({ id: "u-1", name: "김조교" }, "i-1", { text: "전달했습니다" })).rejects.toMatchObject({
      status: 404,
    });
    // 심사용 데모 직원은 실제 학생의 지시에 기록할 수 없다
    vi.mocked(prisma.studentInstruction.findFirst).mockResolvedValue({ studentId: "s-1" } as never);
    await expect(
      recordParentReply({ id: "review-demo-staff", name: "데모" }, "i-1", { text: "전달했습니다" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.studentInstruction.update).not.toHaveBeenCalled();

    // 앱을 쓰지 않는 학부모(연결 없음) — 기록 전에는 답장 보낼 때
    vi.mocked(prisma.studentInstruction.update).mockResolvedValue({
      ...sentRow,
      replySentText: "말씀하신 내용 전달했습니다.",
      replySentAt: new Date("2026-11-16T11:00:00Z"),
      replySentByName: "김조교",
    } as never);
    const item = await recordParentReply({ id: "u-1", name: " 김조교 " }, "i-1", { text: " 말씀하신 내용 전달했습니다. " });
    expect(vi.mocked(prisma.studentInstruction.update).mock.calls[0][0].data).toMatchObject({
      replySentText: "말씀하신 내용 전달했습니다.",
      replySentByName: "김조교",
      replySentAt: expect.any(Date),
    });
    expect(item.reply).toEqual({ text: "말씀하신 내용 전달했습니다.", at: "2026-11-16T11:00:00.000Z", byName: "김조교" });
    expect(item.request?.parentInApp).toBe(false);
    expect(item.replyDue).toBe(false);
    expect(sendMobilePush).not.toHaveBeenCalled();
  });
});

describe("AI 초안 시작일", () => {
  it("처리방침 시행일(2026-11-24) 전에는 초안을 만들지 않는다", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-23T23:59:00+09:00") });
    try {
      vi.mocked(prisma.communication.findFirst).mockResolvedValue({
        id: "c-1",
        content: "[학습] 수학 더",
        studentId: "s-1",
        student: { grade: "고2" },
        instructions: [],
      } as never);
      await expect(draftInstructionFromRequest("c-1")).resolves.toBeNull();
      await expect(draftInstructionFromRequest("c-1", { force: true })).rejects.toMatchObject({ status: 422 });
      expect(prisma.studentInstruction.create).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
