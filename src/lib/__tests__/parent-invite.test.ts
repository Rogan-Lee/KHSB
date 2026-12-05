import { describe, expect, it } from "vitest";

import {
  groupStudentsByParentPhone,
  resolveParentInviteTargets,
} from "@/lib/parent-invite";

describe("resolveParentInviteTargets", () => {
  it("새 필드(targetStudentIds)가 있으면 그대로 사용하고 레거시 페이로드는 무시한다", () => {
    expect(
      resolveParentInviteTargets(
        {
          targetStudentId: "a",
          targetStudentIds: ["a", "b"],
          parentRelation: "모",
        },
        JSON.stringify({ relation: "부", studentIds: ["z"] }),
      ),
    ).toEqual({ studentIds: ["a", "b"], relation: "모" });
  });

  it("새 필드가 비어 있으면 레거시 AuthVerification 페이로드로 폴백한다", () => {
    expect(
      resolveParentInviteTargets(
        { targetStudentId: "a", targetStudentIds: [], parentRelation: null },
        JSON.stringify({ relation: "부", studentIds: ["a", "b"] }),
      ),
    ).toEqual({ studentIds: ["a", "b"], relation: "부" });
  });

  it("레거시 페이로드가 깨져 있으면 targetStudentId 단건으로 폴백한다", () => {
    expect(
      resolveParentInviteTargets(
        { targetStudentId: "a", targetStudentIds: [], parentRelation: null },
        "not-json",
      ),
    ).toEqual({ studentIds: ["a"], relation: null });
  });
});

describe("groupStudentsByParentPhone", () => {
  const ids = (groups: { id: string }[][]) => groups.map((g) => g.map((s) => s.id));

  it("학부모 전화번호가 다른 학생은 링크가 따로 나온다", () => {
    expect(
      ids(
        groupStudentsByParentPhone([
          { id: "a", parentPhone: "010-1111-1111" },
          { id: "b", parentPhone: "010-2222-2222" },
          { id: "c", parentPhone: "010-3333-3333" },
        ]),
      ),
    ).toEqual([["a"], ["b"], ["c"]]);
  });

  it("전화번호가 같은 형제·자매는 표기가 달라도 한 묶음이고 고른 순서를 지킨다", () => {
    expect(
      ids(
        groupStudentsByParentPhone([
          { id: "a", parentPhone: "010-1111-1111" },
          { id: "b", parentPhone: "010-2222-2222" },
          { id: "c", parentPhone: "01011111111" },
        ]),
      ),
    ).toEqual([["a", "c"], ["b"]]);
  });

  it("전화번호가 비어 있으면 서로 묶지 않는다", () => {
    expect(
      ids(
        groupStudentsByParentPhone([
          { id: "a", parentPhone: "" },
          { id: "b", parentPhone: null },
          { id: "c", parentPhone: "-" },
        ]),
      ),
    ).toEqual([["a"], ["b"], ["c"]]);
  });
});
