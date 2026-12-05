// 학부모 요청함(소통 › 학부모 요청) — 요청 한 건이 어떻게 처리됐는지 한 줄기로 본다:
// 요청 → 답장 → 학생에게 전달 → 학생 확인 → 이행 확인.
// "use server" 파일이 아니므로 여기 export 는 공개 엔드포인트가 아니다. 호출 측이 권한을 확인한다.

import { z } from "zod";

import { parseReplier } from "@/lib/inquiry-reply";
import { MobileApiError } from "@/lib/mobile-auth";
import { INQUIRY_KINDS, splitKind } from "@/lib/mobile-parent-inquiries";
import { parentWrittenKeys } from "@/lib/parent-inquiry-reply";
import { prisma } from "@/lib/prisma";
import { NOT_DEMO } from "@/lib/student-filters";

const LIST_LIMIT = 150;
const NOTE_MAX_LEN = 200;

/** 요청이 어디까지 갔는지 — 목록의 상태 표시와 오른쪽 진행 단계가 같이 쓴다 */
export const REQUEST_STEPS = ["REQUESTED", "REPLIED", "DELIVERED", "ACKED", "DONE"] as const;
export type RequestStep = (typeof REQUEST_STEPS)[number];
export const REQUEST_STEP_LABEL: Record<RequestStep, string> = {
  REQUESTED: "요청",
  REPLIED: "답장",
  DELIVERED: "학생에게 전달",
  ACKED: "학생 확인",
  DONE: "이행 확인",
};

const deliverySelect = {
  id: true,
  content: true,
  sentAt: true,
  sentByName: true,
  ackedAt: true,
  doneAt: true,
  doneByName: true,
  doneNote: true,
} as const;

type DeliveryRow = {
  id: string;
  content: string;
  sentAt: Date | null;
  sentByName: string | null;
  ackedAt: Date | null;
  doneAt: Date | null;
  doneByName: string | null;
  doneNote: string | null;
};

const toDelivery = (d: DeliveryRow) => ({
  id: d.id,
  content: d.content,
  sentAt: d.sentAt!.toISOString(),
  sentByName: d.sentByName ?? "운영진",
  ackedAt: d.ackedAt?.toISOString() ?? null,
  doneAt: d.doneAt?.toISOString() ?? null,
  doneByName: d.doneByName,
  doneNote: d.doneNote,
});
export type Delivery = ReturnType<typeof toDelivery>;

/** 가장 멀리 간 단계. 답장과 전달은 둘 다 없어도 되고 순서도 없다 — 전달이 있으면 전달 쪽 단계를 따른다 */
export function requestStep(t: { reply: unknown; deliveries: { ackedAt: string | null; doneAt: string | null }[] }): RequestStep {
  if (t.deliveries.length > 0) {
    if (t.deliveries.every((d) => d.doneAt)) return "DONE";
    if (t.deliveries.every((d) => d.ackedAt)) return "ACKED";
    return "DELIVERED";
  }
  return t.reply ? "REPLIED" : "REQUESTED";
}

/**
 * 최근 학부모 요청과 그 흐름. open = 아직 확인 처리하지 않은 것(기존 "확인" 체크와 같은 기준).
 * direct = 학부모 요청 없이 학생에게 바로 전달한 글.
 */
export async function getParentRequestInbox() {
  const [requests, direct] = await Promise.all([
    prisma.communication.findMany({
      where: { type: "PARENT_REQUEST", student: { ...NOT_DEMO, status: "ACTIVE" } },
      orderBy: { createdAt: "desc" },
      take: LIST_LIMIT,
      select: {
        id: true,
        content: true,
        createdAt: true,
        createdById: true,
        createdByName: true,
        isChecked: true,
        checkedAt: true,
        reply: true,
        repliedAt: true,
        repliedByName: true,
        student: { select: { id: true, name: true, grade: true, school: true } },
        instructions: { orderBy: { createdAt: "asc" }, select: { ...deliverySelect, createdAt: true } },
      },
    }),
    prisma.studentInstruction.findMany({
      where: { communicationId: null, sentAt: { not: null }, student: { ...NOT_DEMO, status: "ACTIVE" } },
      orderBy: { sentAt: "desc" },
      take: LIST_LIMIT,
      select: { ...deliverySelect, student: { select: { id: true, name: true, grade: true, school: true } } },
    }),
  ]);
  const fromParent = await parentWrittenKeys(requests.map((r) => ({ createdById: r.createdById, studentId: r.student.id })));

  const threads = requests.map((r) => {
    const { kind, content } = splitKind(r.content);
    const draft = r.instructions.find((i) => !i.sentAt);
    const thread = {
      id: r.id,
      kindLabel: INQUIRY_KINDS[kind],
      content,
      createdAt: r.createdAt.toISOString(),
      createdByName: r.createdByName,
      /** 학부모가 앱으로 보낸 요청만 답장할 수 있다 (운영진이 대신 적은 요청은 갈 곳이 없다) */
      canReply: fromParent.has(`${r.createdById}:${r.student.id}`),
      /** 처리 전 — 답장·전달·확인만 중 아무것도 하지 않았거나, AI 가 먼저 답해 사람이 아직 안 본 것 */
      open: !r.isChecked,
      checkedAt: r.checkedAt?.toISOString() ?? null,
      student: r.student,
      reply: r.reply ? { content: r.reply, at: r.repliedAt?.toISOString() ?? null, ...parseReplier(r.repliedByName) } : null,
      /** 아직 보내지 않은 전달 사항 초안 (AI) */
      draft: draft ? { id: draft.id, content: draft.content } : null,
      deliveries: r.instructions.filter((i) => i.sentAt).map(toDelivery),
    };
    return { ...thread, step: requestStep(thread) };
  });

  return {
    threads,
    direct: direct.map((d) => ({ ...toDelivery(d), student: d.student })),
    counts: {
      open: threads.filter((t) => t.open).length,
      /** 전달은 했는데 이행 확인이 남은 것 */
      toConfirm: threads.filter((t) => t.step === "DELIVERED" || t.step === "ACKED").length,
    },
  };
}

export type ParentRequestInbox = Awaited<ReturnType<typeof getParentRequestInbox>>;
export type RequestThread = ParentRequestInbox["threads"][number];

const doneSchema = z.object({
  id: z.string().min(1),
  note: z.string().trim().max(NOTE_MAX_LEN, `메모는 ${NOTE_MAX_LEN}자까지 쓸 수 있어요`).optional(),
  undo: z.boolean().optional(),
});

/** 이행 확인 — 학생에게 전달한 글에만. 다시 누르면 메모를 고치고, undo 면 되돌린다 */
export async function confirmInstructionDone(staff: { id: string; name?: string | null }, input: unknown) {
  const parsed = doneSchema.safeParse(input);
  if (!parsed.success) throw new MobileApiError(parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요", 400);
  const { id, note, undo } = parsed.data;
  const row = await prisma.studentInstruction.findUnique({ where: { id }, select: { studentId: true, sentAt: true } });
  if (!row?.sentAt) throw new MobileApiError("학생에게 전달한 글을 찾을 수 없습니다", 404);
  await prisma.studentInstruction.update({
    where: { id },
    data: undo
      ? { doneAt: null, doneByName: null, doneNote: null }
      : { doneAt: new Date(), doneByName: staff.name?.trim() || "운영진", doneNote: note || null },
    select: { id: true },
  });
  return { studentId: row.studentId };
}
