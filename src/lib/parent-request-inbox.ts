// 학부모 요청함(소통 › 학부모 요청) — 요청 한 건이 어떻게 처리됐는지 한 줄기로 본다:
// 요청 → 답장 → 학생에게 전달 → 학생 확인 → 이후 경과.
// 전달한 글의 모양(이후 경과·직접 보낸 답장 기록·답장 글)은 student-instructions.ts 의 toStaffView 를 그대로 쓴다.
// "use server" 파일이 아니므로 여기 export 는 공개 엔드포인트가 아니다. 호출 측이 권한을 확인한다.

import { channelLabel } from "@/lib/guidance-request";
import { parseReplier } from "@/lib/inquiry-reply";
import { INQUIRY_KINDS, splitKind } from "@/lib/mobile-parent-inquiries";
import { prisma } from "@/lib/prisma";
import { NOT_DEMO } from "@/lib/student-filters";
import { parentKey, parentsInApp, staffSelect, toStaffView } from "@/lib/student-instructions";

const LIST_LIMIT = 150;

/** 요청이 어디까지 갔는지 — 목록의 상태 표시와 오른쪽 진행 단계가 같이 쓴다 */
export const REQUEST_STEPS = ["REQUESTED", "REPLIED", "DELIVERED", "ACKED", "RESULT"] as const;
export type RequestStep = (typeof REQUEST_STEPS)[number];
export const REQUEST_STEP_LABEL: Record<RequestStep, string> = {
  REQUESTED: "요청",
  REPLIED: "답장",
  DELIVERED: "학생에게 전달",
  ACKED: "학생 확인",
  RESULT: "이후 경과",
};

/** 가장 멀리 간 단계. 답장과 전달은 둘 다 없어도 되고 순서도 없다 — 전달이 있으면 전달 쪽 단계를 따른다 */
export function requestStep(t: { reply: unknown; deliveries: { ackedAt: string | null; result: unknown }[] }): RequestStep {
  if (t.deliveries.length > 0) {
    if (t.deliveries.every((d) => d.result)) return "RESULT";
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
  const active = { ...NOT_DEMO, status: "ACTIVE" as const };
  const [requests, direct] = await Promise.all([
    prisma.communication.findMany({
      where: { type: "PARENT_REQUEST", student: active },
      orderBy: { createdAt: "desc" },
      take: LIST_LIMIT,
      select: {
        id: true,
        content: true,
        createdAt: true,
        createdById: true,
        createdByName: true,
        requesterId: true,
        channel: true,
        isChecked: true,
        checkedAt: true,
        reply: true,
        repliedAt: true,
        repliedByName: true,
        student: { select: { id: true, name: true, grade: true, school: true } },
        instructions: { orderBy: { createdAt: "asc" }, select: staffSelect },
      },
    }),
    prisma.studentInstruction.findMany({
      where: { communicationId: null, sentAt: { not: null }, student: active },
      orderBy: { sentAt: "desc" },
      take: LIST_LIMIT,
      select: staffSelect,
    }),
  ]);
  const inApp = await parentsInApp(requests);

  const threads = requests.map((r) => {
    const { kind, content } = splitKind(r.content);
    const views = r.instructions.map((i) => toStaffView(i, inApp));
    const draft = views.find((v) => v.isDraft);
    const parentInApp = inApp.has(parentKey(r, r.student.id));
    const thread = {
      id: r.id,
      kindLabel: INQUIRY_KINDS[kind],
      content,
      createdAt: r.createdAt.toISOString(),
      createdByName: r.createdByName,
      /** 운영진이 대신 적은 요청을 받은 경로("카카오톡"·"문자"·"전화") — 학부모가 앱에서 쓴 요청은 null */
      channel: channelLabel(r.channel),
      /** 요청한 학부모가 앱 알림을 받는지 — false 면 전달한 뒤 답장 글을 복사해 직접 보내고 기록한다 */
      parentInApp,
      /** 학부모가 앱으로 직접 보낸 요청만 앱 답장을 보낼 수 있다 (운영진이 대신 적은 요청은 갈 곳이 없다) */
      canReply: !r.requesterId && parentInApp,
      /** 처리 전 — 답장·전달·확인만 중 아무것도 하지 않았거나, 캐릭터가 먼저 답해 사람이 아직 안 본 것 */
      open: !r.isChecked,
      checkedAt: r.checkedAt?.toISOString() ?? null,
      student: r.student,
      /** 앱으로 보낸 답장 — ai 면 캐릭터가 먼저 답한 것 */
      reply: r.reply ? { content: r.reply, at: r.repliedAt?.toISOString() ?? null, ...parseReplier(r.repliedByName) } : null,
      /** 아직 보내지 않은 전달 사항 초안 (AI) */
      draft: draft ? { id: draft.id, content: draft.content } : null,
      /** 학생에게 전달한 글 — 이후 경과(result)·직접 보낸 답장 기록(reply)·답장 글(replyText)이 붙어 있다 */
      deliveries: views.filter((v) => !v.isDraft),
    };
    return { ...thread, step: requestStep(thread) };
  });

  return {
    threads,
    direct: direct.map((d) => toStaffView(d, inApp)),
    counts: {
      open: threads.filter((t) => t.open).length,
      /** 전달은 했는데 이후 경과가 남은 것 */
      toFollowUp: threads.filter((t) => t.step === "DELIVERED" || t.step === "ACKED").length,
    },
  };
}

export type ParentRequestInbox = Awaited<ReturnType<typeof getParentRequestInbox>>;
export type RequestThread = ParentRequestInbox["threads"][number];
export type Delivery = RequestThread["deliveries"][number];
