import { expect, it } from "vitest";

import { crossesDemoWall, demoWall, isDemoId, NOT_DEMO, offlineStudentWhere } from "@/lib/student-filters";

it("데모 id 는 시드 스크립트가 쓰는 접두어로 가린다", () => {
  expect(isDemoId("review-demo-student")).toBe(true);
  expect(isDemoId("review-demo-auth-staff")).toBe(true);
  expect(isDemoId("client-demo-student")).toBe(true);
  expect(isDemoId("cmf3k2x9d0001abcd")).toBe(false);
});

it("오프라인 학생 조건은 데모를 빼고, 넘겨받은 조건을 그대로 얹는다", () => {
  expect(offlineStudentWhere({ status: "ACTIVE" })).toEqual({ isOnlineManaged: false, ...NOT_DEMO, status: "ACTIVE" });
});

it("실제 운영진에게는 데모를 숨기고, 데모 직원에게는 데모만 보여 준다", () => {
  expect(demoWall("cmf3k2x9d0001abcd")).toBe(NOT_DEMO);
  expect(demoWall("review-demo-staff")).toEqual({
    OR: [{ id: { startsWith: "review-demo-" } }, { id: { startsWith: "client-demo-" } }],
  });
  expect(crossesDemoWall("review-demo-staff", "cmf3k2x9d0001abcd")).toBe(true);
  expect(crossesDemoWall("review-demo-staff", "review-demo-student")).toBe(false);
  expect(crossesDemoWall("cmf3k2x9d0001abcd", "review-demo-student")).toBe(false);
});
