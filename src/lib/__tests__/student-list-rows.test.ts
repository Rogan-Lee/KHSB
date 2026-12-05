import { describe, expect, it } from "vitest";

import { seatRows, sortStudents } from "@/lib/student-list-rows";

const student = (name: string, seat: string | null, extra: { startDate?: string; mentor?: string } = {}) => ({
  name,
  seat,
  school: null,
  grade: null,
  mentor: extra.mentor ? { name: extra.mentor } : null,
  startDate: extra.startDate ?? "2026-03-02",
  status: "ACTIVE",
});

const label = (row: ReturnType<typeof seatRows<ReturnType<typeof student>>>[number]) =>
  row.type === "empty" ? `빈 ${row.seatNum}` : row.student.name;

describe("seatRows", () => {
  it("좌석 번호 순으로 늘어놓고 빈 번호를 채운다 — 서버가 준 글자 순(1, 10, 2)을 숫자 순으로 바로잡는다", () => {
    const rows = seatRows([student("가", "1"), student("나", "10"), student("다", "2")], 4);
    expect(rows.map(label)).toEqual(["가", "다", "빈 3", "빈 4", "나"]);
  });

  it("원생은 한 명도 빠지지 않는다 — 같은 좌석 둘, 번호 밖 좌석, 좌석 없음", () => {
    const rows = seatRows(
      [student("가", "2"), student("나", " 2 "), student("다", "A-57"), student("라", null), student("마", "")],
      2,
    );
    expect(rows.map(label)).toEqual(["빈 1", "가", "나", "다", "라", "마"]);
  });
});

describe("sortStudents", () => {
  const rows = [
    student("나", "10", { startDate: "2026-05-01", mentor: "박" }),
    student("가", "2", { startDate: "2026-09-01" }),
    student("다", "A-1", { startDate: "2026-01-01", mentor: "김" }),
  ];

  it("좌석은 숫자로 견주고 번호 없는 좌석은 뒤로 보낸다", () => {
    expect(sortStudents(rows, { key: "seat", dir: "asc" }).map((s) => s.name)).toEqual(["가", "나", "다"]);
  });

  it("내림차순과 날짜 정렬", () => {
    expect(sortStudents(rows, { key: "startDate", dir: "desc" }).map((s) => s.name)).toEqual(["가", "나", "다"]);
    expect(sortStudents(rows, { key: "name", dir: "desc" }).map((s) => s.name)).toEqual(["다", "나", "가"]);
  });

  it("저장돼 있던 정렬 키가 낯설면 받은 순서 그대로 둔다", () => {
    expect(sortStudents(rows, { key: "없는열" as "name", dir: "asc" })).toBe(rows);
  });
});
