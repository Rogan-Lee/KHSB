import { describe, expect, it } from "vitest";
import { deliveryStepRows, threadEvents, threadStepRows } from "./request-steps";

const T1 = "2026-12-05T01:00:00.000Z";
const T2 = "2026-12-05T02:00:00.000Z";
const T3 = "2026-12-06T03:00:00.000Z";
const states = (rows: { state: string }[]) => rows.map((r) => r.state);

describe("threadStepRows", () => {
  it("답장 없이 전달하면 답장은 건너뛴 단계", () => {
    const rows = threadStepRows({
      createdAt: T1,
      reply: null,
      deliveries: [{ sentAt: T2, ackedAt: null, doneAt: null }],
      step: "DELIVERED",
      open: false,
    });
    expect(states(rows)).toEqual(["done", "skipped", "current", "todo", "todo"]);
    expect(rows[2].at).toBe(T2);
  });

  it("학생 확인 없이 이행 확인하면 학생 확인은 건너뛴 단계, 일부만 확인이면 건수", () => {
    const rows = threadStepRows({
      createdAt: T1,
      reply: { at: T2 },
      deliveries: [
        { sentAt: T2, ackedAt: T3, doneAt: T3 },
        { sentAt: T2, ackedAt: null, doneAt: T3 },
      ],
      step: "DONE",
      open: false,
    });
    expect(states(rows)).toEqual(["done", "done", "done", "skipped", "current"]);
    expect(rows[3].partial).toBe("1/2건");
    expect(rows[4].at).toBe(T3);
  });

  it("확인만 하고 닫으면 답장·전달은 건너뛴 단계, 처리 전이면 아직", () => {
    const base = { createdAt: T1, reply: null, deliveries: [], step: "REQUESTED" as const };
    expect(states(threadStepRows({ ...base, open: false }))).toEqual(["current", "skipped", "skipped", "todo", "todo"]);
    expect(states(threadStepRows({ ...base, open: true }))).toEqual(["current", "todo", "todo", "todo", "todo"]);
  });
});

it("바로 전달은 전달부터 세 줄", () => {
  const rows = deliveryStepRows({ sentAt: T1, ackedAt: T2, doneAt: null });
  expect(rows.map((r) => [r.step, r.state])).toEqual([
    ["DELIVERED", "done"],
    ["ACKED", "current"],
    ["DONE", "todo"],
  ]);
});

it("threadEvents 는 요청 뒤를 시간 순서로 — 전달 뒤에 쓴 답장은 전달 아래", () => {
  const delivery = { id: "d", content: "", sentAt: T2, sentByName: "", ackedAt: null, doneAt: null, doneByName: null, doneNote: null };
  const events = threadEvents({
    createdAt: T1,
    reply: { content: "", at: T3, ai: false, name: "" },
    deliveries: [delivery],
    open: false,
    checkedAt: T2,
  });
  expect(events.map((e) => e.kind)).toEqual(["request", "delivery", "reply"]);
  expect(
    threadEvents({ createdAt: T1, reply: null, deliveries: [], open: false, checkedAt: T2 }).map((e) => e.kind),
  ).toEqual(["request", "checked"]);
});
