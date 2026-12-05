// 원생 목록(목록 보기)의 행 순서 — 좌석 순 배치와 머리글 정렬. 화면: components/students/students-table.tsx

import type { SortState } from "@/hooks/use-sortable-table";

export type SeatRow<T> = { type: "student"; student: T } | { type: "empty"; seatNum: string };

/**
 * 좌석 번호 순(1~totalSeats)으로 늘어놓고, 아무도 없는 번호는 빈 자리 행으로 채운다.
 * 번호 밖 좌석(A-57 등)과 좌석 없는 원생은 뒤에 붙인다. 같은 좌석에 둘이 있어도 둘 다 남긴다.
 */
export function seatRows<T extends { seat: string | null }>(students: T[], totalSeats: number): SeatRow<T>[] {
  const bySeat = new Map<string, T[]>();
  const noSeat: T[] = [];
  for (const s of students) {
    const seat = s.seat?.trim();
    if (!seat) noSeat.push(s);
    else bySeat.set(seat, [...(bySeat.get(seat) ?? []), s]);
  }

  const rows: SeatRow<T>[] = [];
  for (let i = 1; i <= totalSeats; i++) {
    const seatNum = String(i);
    const seated = bySeat.get(seatNum);
    if (!seated) rows.push({ type: "empty", seatNum });
    else for (const student of seated) rows.push({ type: "student", student });
    bySeat.delete(seatNum);
  }
  for (const student of [...bySeat.values()].flat().concat(noSeat)) rows.push({ type: "student", student });
  return rows;
}

export type StudentSortKey = "seat" | "name" | "school" | "mentor" | "startDate" | "status";

type SortableStudent = {
  seat: string | null;
  name: string;
  school: string | null;
  grade: string | null;
  mentor: { name: string | null } | null;
  startDate: Date | string;
  status: string;
};

const SORT_VALUE: Record<StudentSortKey, (s: SortableStudent) => string | number> = {
  seat: (s) => {
    const n = s.seat ? parseInt(s.seat, 10) : NaN;
    return isNaN(n) ? Number.MAX_SAFE_INTEGER : n; // 번호 없는 좌석은 뒤로
  },
  name: (s) => s.name,
  school: (s) => `${s.school ?? ""} ${s.grade ?? ""}`,
  mentor: (s) => s.mentor?.name ?? "",
  startDate: (s) => new Date(s.startDate).getTime(),
  status: (s) => s.status,
};

/** 머리글 정렬. 값이 같으면 받은 순서를 지키고, 저장돼 있던 정렬 키가 낯설면 받은 그대로 돌려준다. */
export function sortStudents<T extends SortableStudent>(
  students: T[],
  sort: NonNullable<SortState<StudentSortKey>>,
): T[] {
  const value = SORT_VALUE[sort.key];
  if (!value) return students;
  const sign = sort.dir === "desc" ? -1 : 1;
  return [...students].sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    return av < bv ? -sign : av > bv ? sign : 0;
  });
}
