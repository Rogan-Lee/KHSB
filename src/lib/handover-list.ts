// 인수인계 화면의 분류 — 일일 목록의 미확인·나에게 온 것, 월간 노트의 학생별 묶음.
// 화면: components/handover/handover-board.tsx · monthly-notes-panel.tsx

type HandoverLike = {
  authorId: string;
  recipientId: string | null;
  reads: { userId: string; confirmedAt: Date | string | null }[];
};

/** 받는 사람(recipientId·recipientName)은 JSON 배열 문자열로 저장된다. 옛 글은 값 하나만 들어 있다. */
export function parseRecipients(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [raw];
  } catch {
    return [raw];
  }
}

/**
 * 미확인 = 다른 사람이 쓴 글인데 내가 "확인"을 누르지 않은 것.
 * 열어 보기만 한 글(confirmedAt 없음)도 미확인이다. 홈 대시보드·운영진 앱과 같은 기준.
 */
export function isUnconfirmed(h: HandoverLike, userId: string): boolean {
  return h.authorId !== userId && !h.reads.some((r) => r.userId === userId && r.confirmedAt != null);
}

/** 나에게 온 것 = 받는 사람에 내가 들어 있는 글 (확인했는지와는 상관없다) */
export function isSentToMe(h: HandoverLike, userId: string): boolean {
  return parseRecipients(h.recipientId).includes(userId);
}

/**
 * 월간 노트를 학생별로 묶는다. 받은 순서(작성 최신순)를 그대로 지키므로
 * 최근 메모가 있는 학생이 먼저 오고, 묶음 안에서도 최근 메모가 먼저다.
 * 이름을 직접 적은 메모(studentId 없음)는 이름이 같은 것끼리 묶는다.
 */
export function groupNotesByStudent<T extends { studentId: string | null; studentName: string }>(notes: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const note of notes) {
    const key = note.studentId ?? `name:${note.studentName}`;
    const group = groups.get(key);
    if (group) group.push(note);
    else groups.set(key, [note]);
  }
  return [...groups.values()];
}
