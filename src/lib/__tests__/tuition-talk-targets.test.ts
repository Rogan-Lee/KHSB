import { describe, expect, it } from "vitest";
import { isMobileNumber, planTalkTargets, type TalkReach } from "@/lib/tuition/talk-targets";

const row = (id: string, talk: Partial<TalkReach> | null, extra: { status?: string; onsite?: boolean } = {}) => ({
  id,
  status: extra.status ?? "REQUESTED",
  talk: talk && { appReach: false, sentAt: null, phoneOk: true, ...talk },
  openPayment: extra.onsite ? { onsite: { paymentId: "p" } } : null,
});

describe("planTalkTargets — 알림톡을 누구에게 보낼지", () => {
  it("청구서마다 한 묶음에만 들어간다 (번호 없음 → 현장 결제 신청 → 이미 보냄 → 앱 알림 → 꼭 필요)", () => {
    const plan = planTalkTargets([
      row("needed", {}),
      row("app", { appReach: true }),
      row("sent", { sentAt: "2026-12-01T00:00:00.000Z" }),
      // 앱 알림을 받더라도 이미 보낸 청구서는 "이미 보냄" — 다시 보내면 포인트가 또 나간다
      row("sent-app", { appReach: true, sentAt: "2026-12-01T00:00:00.000Z" }),
      row("no-phone", { phoneOk: false, appReach: true }),
      row("onsite", {}, { onsite: true }),
      row("paid", {}, { status: "PAID" }),
      row("no-info", null),
    ]);
    const ids = Object.fromEntries(Object.entries(plan).map(([key, rows]) => [key, rows.map((r) => r.id)]));
    expect(ids).toEqual({
      needed: ["needed"],
      app: ["app"],
      sent: ["sent", "sent-app"],
      noPhone: ["no-phone"],
      onsite: ["onsite"],
    });
  });
});

describe("isMobileNumber", () => {
  it("하이픈·공백을 빼고 01x 로 시작하는 10~11자리만 휴대폰 번호다", () => {
    expect(["010-1234-5678", "01012345678", "011 234 5678"].map(isMobileNumber)).toEqual([true, true, true]);
    expect([null, "", "02-123-4567", "0101234", "010123456789"].map(isMobileNumber)).toEqual([false, false, false, false, false]);
  });
});
