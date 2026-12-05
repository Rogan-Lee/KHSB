import { describe, expect, it } from "vitest";

import { guidanceStatus, guidanceSteps } from "../../../apps/mobile/src/features/parent/guidance-progress";

const base = {
  createdAt: "2026-12-01T01:00:00.000Z",
  checked: false,
  checkedAt: null,
};
const sent = { content: "숙제는 그날 끝내고 가자", sentAt: "2026-12-01T03:00:00.000Z", ackedAt: null };

describe("guidance progress", () => {
  it("waits for delivery until staff act on it", () => {
    expect(guidanceStatus(base)).toBe("waiting");
    expect(guidanceSteps(base).map((s) => [s.title, s.done])).toEqual([
      ["요청 접수", true],
      ["학생에게 전달", false],
      ["학생 확인", false],
      ["이후 경과", false],
    ]);
  });

  it("reads as handled without a delivery when staff only checked it", () => {
    const item = { ...base, checked: true, checkedAt: "2026-12-01T02:00:00.000Z", instructions: [] };
    expect(guidanceStatus(item)).toBe("checked");
    const steps = guidanceSteps(item);
    expect(steps.map((s) => s.title)).toEqual(["요청 접수", "선생님 확인"]);
    expect(steps[1]).toMatchObject({ done: true, at: item.checkedAt });
    expect(steps[1].note).toContain("따로 전달한 내용은 없어요");
  });

  it("shows a staff or AI reply as its own step right after the request", () => {
    const reply = { content: "이번 주부터 그렇게 지도하겠습니다.", repliedAt: "2026-12-01T02:30:00.000Z", by: "운영진" };
    const steps = guidanceSteps({ ...base, checked: true, checkedAt: reply.repliedAt, reply, instructions: [sent] });
    expect(steps.map((s) => s.title)).toEqual(["요청 접수", "운영진 답장", "학생에게 전달", "학생 확인", "이후 경과"]);
    expect(steps[1]).toMatchObject({ done: true, at: reply.repliedAt, quote: reply.content });
  });

  it("follows one delivery from sent to acked to result", () => {
    const delivered = { ...base, checked: true, instructions: [sent] };
    expect(guidanceStatus(delivered)).toBe("sent");
    expect(guidanceSteps(delivered)[1]).toMatchObject({ done: true, at: sent.sentAt, quote: sent.content });
    expect(guidanceSteps(delivered)[2]).toMatchObject({ done: false, note: "아직 확인 전" });

    const acked = { ...delivered, instructions: [{ ...sent, ackedAt: "2026-12-01T04:00:00.000Z" }] };
    expect(guidanceStatus(acked)).toBe("acked");
    expect(guidanceSteps(acked)[2]).toMatchObject({ done: true, at: "2026-12-01T04:00:00.000Z" });
    expect(guidanceSteps(acked)[3].done).toBe(false);

    const result = { note: "이번 주는 숙제를 다 하고 갔어요", at: "2026-12-04T04:00:00.000Z" };
    const withResult = { ...acked, instructions: [{ ...acked.instructions[0], result }] };
    expect(guidanceStatus(withResult)).toBe("result");
    expect(guidanceSteps(withResult)[3]).toMatchObject({ done: true, at: result.at, quote: result.note });
  });

  it("repeats the delivery steps for each instruction and needs every ack", () => {
    const item = {
      ...base,
      checked: true,
      instructions: [{ ...sent, ackedAt: "2026-12-01T04:00:00.000Z" }, sent],
    };
    expect(guidanceStatus(item)).toBe("sent");
    expect(guidanceSteps(item)).toHaveLength(7);
  });

  it("names the channel of a request staff registered, with the right particle", () => {
    const note = (channel: string | null) => guidanceSteps({ ...base, channel })[0].note;
    expect(note("카카오톡")).toBe("카카오톡으로 주신 요청");
    expect(note("문자")).toBe("문자로 주신 요청");
    expect(note("전화")).toBe("전화로 주신 요청");
    expect(note(null)).toBeUndefined();
  });
});
