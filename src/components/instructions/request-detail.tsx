import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { dateTime, type StepLabels, type StepRow } from "./request-steps";

export type ReplySources = { sources: string[]; searched: string[] };

const DOT: Record<StepRow["state"], string> = {
  current: "bg-bg-brand-solid shadow-[0_0_0_3px_var(--seed-color-bg-brand-weak)]",
  done: "bg-fg-neutral-subtle",
  todo: "shadow-[inset_0_0_0_1.5px_var(--seed-color-stroke-neutral-weak)]",
  skipped: "shadow-[inset_0_0_0_1.5px_var(--seed-color-stroke-neutral-weak)]",
};

const LABEL: Record<StepRow["state"], string> = {
  current: "t4-bold text-fg-neutral",
  done: "t4-medium text-fg-neutral",
  todo: "t4-regular text-fg-placeholder",
  skipped: "t4-regular text-fg-placeholder",
};

/** 진행 단계 — 점 + 단계 이름 + 시각. 지금 단계는 채운 점, 건너뛴 단계는 "없음" */
export function StepList({ rows, labels }: { rows: StepRow[]; labels: StepLabels }) {
  return (
    <ol className="flex flex-col">
      {rows.map((r, i) => {
        const last = i === rows.length - 1;
        const reached = r.state === "current" || r.state === "done";
        return (
          <li key={r.step} className="flex gap-x2_5 t4-regular" aria-current={r.state === "current" ? "step" : undefined}>
            <span className="flex w-2.5 shrink-0 flex-col items-center" aria-hidden>
              <span className="flex h-[1lh] items-center">
                <span className={cn("size-2.5 rounded-full", DOT[r.state])} />
              </span>
              {!last && <span className="w-px flex-1 bg-stroke-neutral-muted" />}
            </span>
            <span className={cn("flex min-w-0 flex-1 items-baseline justify-between gap-x2", !last && "pb-x3")}>
              <span className={LABEL[r.state]}>{labels[r.step]}</span>
              <span
                className={cn("shrink-0 t3-regular tabular-nums", reached ? "text-fg-neutral-subtle" : "text-fg-placeholder")}
              >
                {reached ? r.at && dateTime(r.at) : (r.partial ?? (r.state === "skipped" ? "없음" : null))}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-x4 py-x4">
      <h3 className="mb-x3 t3-bold text-fg-neutral-subtle">{title}</h3>
      {children}
    </section>
  );
}

function DocList({ label, titles }: { label: string; titles: string[] }) {
  return (
    <div>
      <p className="t3-medium text-fg-neutral-muted">{label}</p>
      <ul className="mt-x1 flex flex-col gap-x0_5">
        {titles.map((title, i) => (
          <li key={`${i}:${title}`} className="break-words t3-regular text-fg-neutral">
            {title}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 오른쪽 정보 — 진행 단계 · 학생 · 근거 문서. 좁은 화면에선 대화 위 접는 칸에 같은 내용이 들어간다 */
export function RequestDetail({
  rows,
  labels,
  note,
  student,
  requestCount,
  docs,
}: {
  rows: StepRow[];
  labels: StepLabels;
  /** 진행 단계 아래 한 줄 (확인만 하고 닫은 요청) */
  note?: string | null;
  /** school 은 학부모 요청에만 있다 (바로 전달한 글은 학년까지) */
  student: { id: string; name: string; grade: string; school?: string | null };
  /** 이 학생이 받은 학부모 요청 수 */
  requestCount: number;
  /** undefined 면 근거 문서 칸을 그리지 않는다 (AI 꺼짐 · 바로 전달), null 이면 아직 초안을 쓰지 않은 것 */
  docs?: ReplySources | null;
}) {
  const meta = [student.grade, student.school].filter(Boolean).join(" · ");
  const sameDocs = docs && docs.searched.length === docs.sources.length && docs.searched.every((t) => docs.sources.includes(t));
  return (
    <div className="divide-y divide-stroke-neutral-muted">
      <Block title="진행 단계">
        <StepList rows={rows} labels={labels} />
        {note && <p className="mt-x3 t3-regular text-fg-neutral-subtle">{note}</p>}
      </Block>

      <Block title="학생">
        <Link
          href={`/students/${student.id}`}
          className="inline-flex items-center gap-x0_5 rounded-r2 t4-bold text-fg-neutral underline-offset-4 hover:underline"
        >
          {student.name}
          <ChevronRight className="size-4 text-fg-placeholder" aria-hidden />
        </Link>
        {meta && <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">{meta}</p>}
        <p className="mt-x2 t3-regular tabular-nums text-fg-neutral-muted">이 학생의 요청 {requestCount}건</p>
      </Block>

      {docs !== undefined && (
        <Block title="근거 문서">
          {docs === null ? (
            <p className="t3-regular text-fg-neutral-subtle">AI 응답 초안을 쓰면 참고한 문서가 여기에 보여요.</p>
          ) : (
            <div className="flex flex-col gap-x3">
              {docs.sources.length > 0 ? (
                <DocList label="답에 쓴 문서" titles={docs.sources} />
              ) : (
                <p className="t3-regular text-fg-neutral-subtle">답에 쓴 문서가 없어요.</p>
              )}
              {!sameDocs && docs.searched.length > 0 && <DocList label="찾아본 문서" titles={docs.searched} />}
            </div>
          )}
        </Block>
      )}
    </div>
  );
}
