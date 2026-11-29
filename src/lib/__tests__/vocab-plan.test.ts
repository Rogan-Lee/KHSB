import { describe, expect, it } from "vitest";

import {
  DEFAULT_WEEKDAY_RULES,
  evaluatePlan,
  extraStatus,
  expandRanges,
  itemKey,
  parseWeekdayRules,
  planItems,
  scheduleDays,
  sortUnits,
  startableKeys,
  withWeekdaysFrom,
  type AttemptLite,
  type PlanConfig,
} from "@/lib/vocab-plan";

// 2026-11-16 = 월요일
const base: PlanConfig = {
  startDate: "2026-11-16",
  startDay: 1,
  totalDays: 10,
  weekdayRules: DEFAULT_WEEKDAY_RULES,
  closed: new Set(),
  deferred: new Set(),
};

const T = { daily: 90, weekly: 85 };

let seq = 0;
function att(p: Partial<AttemptLite> & Pick<AttemptLite, "kind" | "dayFrom">): AttemptLite {
  return {
    id: `a${++seq}`,
    status: "SUBMITTED",
    score: 100,
    submittedAt: new Date("2026-11-16T10:00:00Z"),
    dueDate: null,
    round: 0,
    retakeOfAttemptId: null,
    ...p,
  };
}

describe("scheduleDays", () => {
  it("월~금 하루 1 Day, 주말은 건너뜀", () => {
    const s = scheduleDays(base);
    expect(s.slice(0, 6).map((d) => d.dueDate)).toEqual([
      "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23",
    ]);
    expect(s).toHaveLength(10);
  });

  it("사유 연기하면 그날 Day 와 이후가 다음 수업일로 밀림, 이전은 그대로", () => {
    const s = scheduleDays({ ...base, deferred: new Set(["2026-11-18"]) });
    expect(s[1]).toEqual({ day: 2, dueDate: "2026-11-17" });
    expect(s[2]).toEqual({ day: 3, dueDate: "2026-11-19" });
    expect(s[4]).toEqual({ day: 5, dueDate: "2026-11-23" });
  });

  it("학원 휴무일도 같은 방식으로 빠짐", () => {
    const s = scheduleDays({ ...base, closed: new Set(["2026-11-16"]) });
    expect(s[0]).toEqual({ day: 1, dueDate: "2026-11-17" });
  });

  it("startDay 부터 시작", () => {
    const s = scheduleDays({ ...base, startDay: 7 });
    expect(s[0]).toEqual({ day: 7, dueDate: "2026-11-16" });
    expect(s).toHaveLength(4);
  });

  it("요일 규칙을 바꾸면 적용일 이후만 바뀜", () => {
    const rules = withWeekdaysFrom(DEFAULT_WEEKDAY_RULES, "2026-11-21", [1, 2, 3, 4, 5, 6]);
    const s = scheduleDays({ ...base, weekdayRules: rules });
    expect(s.slice(4, 7).map((d) => d.dueDate)).toEqual(["2026-11-20", "2026-11-21", "2026-11-23"]);
  });

  it("수업 요일이 없으면 빈 일정 (무한 루프 없음)", () => {
    expect(scheduleDays({ ...base, weekdayRules: [{ from: "2000-01-01", days: [] }] })).toEqual([]);
  });
});

describe("planItems", () => {
  it("주간 점검은 Day 5j 와 같은 날, 일일 시험 다음", () => {
    const items = planItems(base);
    const fri = items.filter((i) => i.dueDate === "2026-11-20");
    expect(fri.map((i) => itemKey(i.kind, i.dayFrom))).toEqual(["DAILY:5", "WEEKLY:1"]);
    expect(fri[1].dayTo).toBe(5);
  });

  it("연기하면 주간 점검도 함께 밀림", () => {
    const items = planItems({ ...base, deferred: new Set(["2026-11-17"]) });
    expect(items.find((i) => i.kind === "WEEKLY")!.dueDate).toBe("2026-11-23");
  });
});

describe("evaluatePlan", () => {
  const today = "2026-11-19"; // 목 — Day 1~3 지났고 Day 4 오늘

  it("안 본 지난 Day = 밀림, 오늘 = 오늘, 이후 = 예정", () => {
    const { items, summary } = evaluatePlan(base, T, [att({ kind: "DAILY", dayFrom: 1 })], today);
    const st = Object.fromEntries(items.map((i) => [itemKey(i.kind, i.dayFrom), i.status]));
    expect(st["DAILY:1"]).toBe("passed");
    expect(st["DAILY:2"]).toBe("overdue");
    expect(st["DAILY:3"]).toBe("overdue");
    expect(st["DAILY:4"]).toBe("today");
    expect(st["DAILY:5"]).toBe("upcoming");
    expect(summary.overdue).toBe(2);
    expect(summary.pace).toBe("behind");
    expect(summary.currentDay).toBe(2);
    expect(summary.progressRate).toBeCloseTo(1 / 4);
    expect(summary.missedStreak).toBe(3);
  });

  it("기준 미달 → 재시험, 재시험 회차 통과 → 통과 (최신 회차 기준)", () => {
    const root = att({ kind: "DAILY", dayFrom: 1, score: 70 });
    const r1 = att({ kind: "DAILY", dayFrom: 1, score: 80, round: 1, retakeOfAttemptId: root.id });
    let v = evaluatePlan(base, T, [root, r1], today);
    expect(v.items[0].status).toBe("retake");
    expect(v.items[0].retakeRounds).toBe(1);
    expect(v.summary.openRetakes).toBe(1);

    const r2 = att({ kind: "DAILY", dayFrom: 1, score: 100, round: 2, retakeOfAttemptId: root.id });
    v = evaluatePlan(base, T, [root, r1, r2], today);
    expect(v.items[0].status).toBe("passed");
    expect(v.items[0].firstScore).toBe(70);
    expect(v.items[0].latestScore).toBe(100);
  });

  it("밀린 Day 를 나중에 보면 지연 일수가 남음", () => {
    const late = att({ kind: "DAILY", dayFrom: 1, dueDate: "2026-11-16", submittedAt: new Date("2026-11-18T05:00:00Z") });
    const { items } = evaluatePlan(base, T, [late], today);
    expect(items[0].status).toBe("passed");
    expect(items[0].lateDays).toBe(2);
  });

  it("사유 연기한 날은 밀림으로 치지 않음", () => {
    const cfg = { ...base, deferred: expandRanges([{ from: "2026-11-17", to: "2026-11-18" }]) };
    const { summary, items } = evaluatePlan(cfg, T, [att({ kind: "DAILY", dayFrom: 1 })], today);
    expect(summary.overdue).toBe(0);
    expect(items.find((i) => i.dayFrom === 2 && i.kind === "DAILY")!.status).toBe("today");
  });

  it("밀린 Day 를 따라잡은 날은 미응시로 치지 않음", () => {
    // Day 1 은 월요일에, 목요일(오늘)에 밀린 Day 2 를 봄 → 화·수만 미응시였고 오늘은 응시
    const catchUp = att({ kind: "DAILY", dayFrom: 2, submittedAt: new Date("2026-11-19T03:00:00Z") });
    const { summary } = evaluatePlan(base, T, [att({ kind: "DAILY", dayFrom: 1 }), catchUp], today);
    expect(summary.missedStreak).toBe(0);
    expect(summary.overdue).toBe(1);
  });

  it("만료된 응시는 무시, 진행 중 응시는 이어 보기", () => {
    const expired = att({ kind: "DAILY", dayFrom: 2, status: "EXPIRED" });
    const open = att({ kind: "DAILY", dayFrom: 2, status: "IN_PROGRESS", submittedAt: null, score: null });
    const { items } = evaluatePlan(base, T, [expired, open], today);
    const d2 = items.find((i) => i.kind === "DAILY" && i.dayFrom === 2)!;
    expect(d2.status).toBe("overdue");
    expect(d2.openAttemptId).toBe(open.id);
  });
});

describe("startableKeys", () => {
  it("밀린 것 중 가장 오래된 것 + 오늘 것, 미래는 안 됨", () => {
    const { items } = evaluatePlan(base, T, [att({ kind: "DAILY", dayFrom: 1 })], "2026-11-19");
    expect([...startableKeys(items, "2026-11-19")].sort()).toEqual(["DAILY:2", "DAILY:4"]);
  });

  it("주간 점검은 같은 날 일일 시험을 본 뒤에", () => {
    const done = [1, 2, 3, 4].map((d) => att({ kind: "DAILY" as const, dayFrom: d }));
    let v = evaluatePlan(base, T, done, "2026-11-20");
    expect([...startableKeys(v.items, "2026-11-20")]).toEqual(["DAILY:5"]);
    v = evaluatePlan(base, T, [...done, att({ kind: "DAILY", dayFrom: 5 })], "2026-11-20");
    expect([...startableKeys(v.items, "2026-11-20")]).toEqual(["WEEKLY:1"]);
  });
});

describe("extraStatus", () => {
  const extra = (p: Partial<Parameters<typeof extraStatus>[0]>) => ({
    ...att({ kind: "EXTRA", dayFrom: null, status: "ASSIGNED", score: null, submittedAt: null }),
    examDueDate: "2026-11-18",
    passScore: 80,
    retakeOnFail: true,
    ...p,
  });

  it("마감 지나면 밀림, 기준 미달이면 재시험(선택 시) 아니면 미통과", () => {
    expect(extraStatus(extra({}), [], "2026-11-19")).toBe("overdue");
    expect(extraStatus(extra({}), [], "2026-11-18")).toBe("todo");
    expect(extraStatus(extra({ status: "SUBMITTED", score: 60 }), [], "2026-11-19")).toBe("retake");
    expect(extraStatus(extra({ status: "SUBMITTED", score: 60, retakeOnFail: false }), [], "2026-11-19")).toBe("failed");
    expect(extraStatus(extra({ status: "SUBMITTED", score: 60, passScore: null }), [], "2026-11-19")).toBe("done");
  });
});

describe("helpers", () => {
  it("parseWeekdayRules 는 잘못된 값을 거르고 정렬", () => {
    expect(parseWeekdayRules(null)).toBeNull();
    expect(parseWeekdayRules([{ from: "x", days: [1] }])).toBeNull();
    expect(
      parseWeekdayRules([
        { from: "2027-01-01", days: [6, 1, 1, 9] },
        { from: "2026-01-01", days: [1] },
      ]),
    ).toEqual([
      { from: "2026-01-01", days: [1] },
      { from: "2027-01-01", days: [1, 6] },
    ]);
  });

  it("sortUnits 는 숫자 순", () => {
    expect(sortUnits(["Day 10", "Day 2", "Day 1", "Day 2"])).toEqual(["Day 1", "Day 2", "Day 10"]);
  });
});
