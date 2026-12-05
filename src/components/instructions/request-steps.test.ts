import { describe, expect, it } from "vitest";
import type { Delivery } from "@/lib/parent-request-inbox";
import { deliveryStep, deliveryStepRows, threadEvents, threadStepRows } from "./request-steps";

const T1 = "2026-12-05T01:00:00.000Z";
const T2 = "2026-12-05T02:00:00.000Z";
const T3 = "2026-12-06T03:00:00.000Z";
const states = (rows: { state: string }[]) => rows.map((r) => r.state);
const sent = (ackedAt: string | null, resultAt: string | null) => ({
  sentAt: T2,
  createdAt: T1,
  ackedAt,
  result: resultAt ? { at: resultAt } : null,
});

describe("threadStepRows", () => {
  it("답장 없이 전달하면 답장은 건너뛴 단계", () => {
    const rows = threadStepRows({
      createdAt: T1,
      reply: null,
      deliveries: [sent(null, null)],
      step: "DELIVERED",
      open: false,
    });
    expect(rows.map((r) => r.step)).toEqual(["REQUESTED", "REPLIED", "DELIVERED", "ACKED", "RESULT"]);
    expect(states(rows)).toEqual(["done", "skipped", "current", "todo", "todo"]);
    expect(rows[2].at).toBe(T2);
  });

  it("학생 확인 없이 이후 경과를 남기면 학생 확인은 건너뛴 단계, 일부만 확인이면 건수", () => {
    const rows = threadStepRows({
      createdAt: T1,
      reply: { at: T2 },
      deliveries: [sent(T3, T3), sent(null, T3)],
      step: "RESULT",
      open: false,
    });
    expect(states(rows)).toEqual(["done", "done", "done", "skipped", "current"]);
    expect(rows[3].partial).toBe("1/2건");
    expect(rows[4].at).toBe(T3);
  });

  it("이후 경과가 일부만 남았으면 건수", () => {
    const rows = threadStepRows({
      createdAt: T1,
      reply: null,
      deliveries: [sent(T3, T3), sent(T3, null)],
      step: "ACKED",
      open: false,
    });
    expect(states(rows)).toEqual(["done", "skipped", "done", "current", "todo"]);
    expect(rows[4].partial).toBe("1/2건");
    expect(rows[4].at).toBeNull();
  });

  it("확인만 하고 닫으면 답장·전달은 건너뛴 단계, 처리 전이면 아직", () => {
    const base = { createdAt: T1, reply: null, deliveries: [], step: "REQUESTED" as const };
    expect(states(threadStepRows({ ...base, open: false }))).toEqual(["current", "skipped", "skipped", "todo", "todo"]);
    expect(states(threadStepRows({ ...base, open: true }))).toEqual(["current", "todo", "todo", "todo", "todo"]);
  });
});

it("전달 한 건의 단계 — 이후 경과 > 학생 확인 > 전달", () => {
  expect(deliveryStep(sent(null, null))).toBe("DELIVERED");
  expect(deliveryStep(sent(T3, null))).toBe("ACKED");
  expect(deliveryStep(sent(null, T3))).toBe("RESULT");
});

it("바로 전달은 전달·학생 확인 두 줄 (이후 경과 없음)", () => {
  const rows = deliveryStepRows(sent(T3, null));
  expect(rows.map((r) => [r.step, r.state])).toEqual([
    ["DELIVERED", "done"],
    ["ACKED", "current"],
  ]);
  expect(deliveryStepRows(sent(null, null)).map((r) => [r.step, r.state])).toEqual([
    ["DELIVERED", "current"],
    ["ACKED", "todo"],
  ]);
});

it("threadEvents 는 요청 뒤를 시간 순서로 — 전달 뒤에 쓴 답장은 전달 아래", () => {
  const delivery: Delivery = {
    id: "d",
    content: "",
    sentByName: "",
    sentAt: T2,
    ackedAt: null,
    isDraft: false,
    createdAt: T1,
    student: { id: "s", name: "", grade: "" },
    request: null,
    result: null,
    reply: null,
    replyDue: false,
    replyText: null,
  };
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
