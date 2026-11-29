"use client";

import type { Tone } from "@/components/backoffice/ui";
import { cn, DAY_NAMES } from "@/lib/utils";
import type { ItemStatus, ExtraStatus } from "@/lib/vocab-plan";
import type { VocabExamDirection } from "@/generated/prisma";

// 진도 관리 탭 공용 — 서버(page.tsx)가 넘기는 모양과 라벨

export type CourseOption = {
  id: string;
  name: string;
  bookId: string;
  bookName: string;
  /** 오늘 적용 중인 수업 요일 */
  days: number[];
  /** 앞으로 바뀔 요일 (있으면) */
  upcoming: { from: string; days: number[] } | null;
  dailyPassScore: number;
  weeklyPassScore: number;
  dailyQuestions: number | null;
  weeklyQuestions: number;
  direction: VocabExamDirection;
  perQuestionSeconds: number;
  isArchived: boolean;
  studentIds: string[];
};

export type ClosedDayRow = { date: string; label: string | null };

export type PlanStudent = {
  id: string;
  name: string;
  grade: string;
  seat: string | null;
  courseId: string | null;
  startDate: string | null;
};

export type BookOption = { id: string; name: string; isArchived: boolean; dayCount: number };

export const ITEM_STATUS: Record<ItemStatus, { label: string; tone: Tone }> = {
  upcoming: { label: "예정", tone: "gray" },
  today: { label: "오늘", tone: "info" },
  overdue: { label: "밀림", tone: "warn" },
  passed: { label: "통과", tone: "ok" },
  retake: { label: "재시험", tone: "bad" },
};

export const EXTRA_STATUS: Record<ExtraStatus, { label: string; tone: Tone }> = {
  todo: { label: "미응시", tone: "gray" },
  overdue: { label: "밀림", tone: "warn" },
  passed: { label: "통과", tone: "ok" },
  retake: { label: "재시험", tone: "bad" },
  failed: { label: "미통과", tone: "bad" },
  done: { label: "완료", tone: "ok" },
};

export const DEFERRAL_STATUS: Record<"PENDING" | "APPROVED" | "REJECTED", { label: string; tone: Tone }> = {
  PENDING: { label: "승인 대기", tone: "warn" },
  APPROVED: { label: "승인", tone: "ok" },
  REJECTED: { label: "거절", tone: "gray" },
};

export const REQUESTED_BY: Record<string, string> = { STUDENT: "학생", PARENT: "학부모", STAFF: "직원" };

export const DIRECTION_LABEL: Record<VocabExamDirection, string> = {
  EN_TO_KO: "영단어 → 뜻",
  KO_TO_EN: "뜻 → 영단어",
  MIXED: "혼합",
};

/** "2026-11-19" → "11/19(목)" */
export function fmtDay(d: string | null | undefined): string {
  if (!d) return "—";
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${DAY_NAMES[dow]})`;
}

export function fmtPct(n: number | null): string {
  return n == null ? "—" : `${Math.round(n * 100)}%`;
}

export function fmtScore(n: number | null): string {
  return n == null ? "—" : `${Math.round(n * 10) / 10}`;
}

/** 월~일 순서 */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function daysLabel(days: number[]): string {
  if (days.length === 0) return "없음";
  if (days.join() === "1,2,3,4,5") return "월~금";
  if (days.join() === "1,2,3,4,5,6") return "월~토";
  return WEEK_ORDER.filter((d) => days.includes(d)).map((d) => DAY_NAMES[d]).join("·");
}

export function WeekdayPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: number[];
  onChange: (days: number[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-x1" role="group" aria-label="수업 요일">
      {WEEK_ORDER.map((d) => {
        const on = value.includes(d);
        return (
          <button
            key={d}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}
            className={cn(
              "grid size-9 place-items-center rounded-full t4-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
              on
                ? "bg-bg-neutral-inverted text-fg-neutral-inverted"
                : "bg-bg-layer-default text-fg-neutral-muted shadow-[inset_0_0_0_1px_var(--seed-color-stroke-neutral-weak)] hover:bg-bg-layer-default-pressed",
            )}
          >
            {DAY_NAMES[d]}
          </button>
        );
      })}
    </div>
  );
}

export function errMsg(e: unknown, fallback = "처리하지 못했어요"): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
