import type { CSSProperties, ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Badge, type Tone } from "@/components/portal/ui";
import { prisma } from "@/lib/prisma";
import {
  internalAverage,
  MOCK_SUBJECTS,
  normalizeAnswers,
  SEMESTERS,
  TARGET_LABELS,
  type DiagnosisReport,
  type Level,
} from "@/lib/admission/core";
import { PrintButton } from "./print-button";

// 입시 진단 — 원장님이 확정한 진단서를 학부모가 로그인 없이 본다. 인쇄용 화면도 겸한다.
// 주소의 토큰(shareToken)이 곧 인증이다. 확정을 풀면 이 링크는 닫힌다 (404).
// 내부용인 "상담 때 확인할 것"(report.questions)과 근거 자료(evidence)는 읽지도 그리지도 않는다.

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#FFFFFF",
};

export const metadata: Metadata = {
  title: { absolute: "입시 진단서 · 강한선배" },
  description: "상담을 위해 작성한 입시 진단서를 보는 페이지입니다.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  openGraph: {
    type: "website",
    siteName: "강한선배",
    title: "입시 진단서",
    description: "입시 진단서를 확인해 주세요.",
    locale: "ko_KR",
  },
};

const SHELL_STYLE = { paddingBottom: "calc(env(safe-area-inset-bottom) + 24px)" } as CSSProperties;

// globals.css 의 인쇄 기본값이 A4 가로라 이 문서만 세로로 되돌린다
const PRINT_PAGE = "@media print { @page { size: A4 portrait; margin: 14mm; } }";

const LEVEL_TONE: Record<Level, Tone> = { 안정: "ok", 적정: "info", 소신: "warn", 상향: "bad", "자료 없음": "gray" };

const semesterLabel = (s: string) => `${s[0]}학년 ${s[2]}학기`;
/** KST 기준 "YYYY.MM.DD" */
const dotDateKST = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10).replaceAll("-", ".");

export default async function DiagnosisReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const diagnosis = await prisma.admissionDiagnosis.findFirst({
    where: { shareToken: token, confirmedAt: { not: null } },
    select: { name: true, grade: true, answers: true, report: true, confirmedAt: true },
  });
  if (!diagnosis?.report || !diagnosis.confirmedAt) notFound();

  const report = diagnosis.report as DiagnosisReport;
  const answers = normalizeAnswers(diagnosis.answers);
  const internal = SEMESTERS.filter((s) => answers.internal[s]).map((s) => [semesterLabel(s), answers.internal[s]]);
  const average = internalAverage(answers);
  const mock = MOCK_SUBJECTS.filter((s) => answers.mock[s]).map((s) => [s, answers.mock[s]]);
  const opinions = [
    ["종합 의견", report.summary],
    ["전형 전략", report.strategy],
    ["교과 활동", report.activities],
  ].filter(([, body]) => body);

  return (
    // 인쇄할 때 min-height 가 남으면 빈 쪽이 하나 더 나올 수 있어 푼다
    <div
      data-portal
      data-seed-color-mode="light-only"
      className="min-h-dvh bg-bg-layer-default print:min-h-0"
      style={SHELL_STYLE}
    >
      <style>{PRINT_PAGE}</style>
      <div className="mx-auto max-w-[720px] px-x5 print:max-w-none print:px-0">
        <header className="flex h-x14 items-center gap-x2" style={{ marginTop: "env(safe-area-inset-top)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/portal-icon.svg" alt="" className="size-x7 rounded-r2" />
          <span className="t7-bold text-fg-neutral">강한선배</span>
          <span className="ml-auto">
            <PrintButton />
          </span>
        </header>

        <main className="flex flex-col gap-x8 pt-x4">
          <div>
            <h1 className="t10-bold text-fg-neutral">입시 진단서</h1>
            <p className="mt-x2 t5-medium text-fg-neutral">
              {[diagnosis.name, diagnosis.grade, answers.school].filter(Boolean).join(" · ")}
            </p>
            <p className="mt-x0_5 t4-regular text-fg-neutral-subtle">작성일 {dotDateKST(diagnosis.confirmedAt)}</p>
          </div>

          {(internal.length > 0 || mock.length > 0) && (
            <Block title="입력한 성적">
              <div className="flex flex-col gap-x4">
                {internal.length > 0 && (
                  <Scores title="내신 평균 등급" items={[...internal, ["전체 평균", String(average)]]} />
                )}
                {mock.length > 0 && (
                  <Scores title={`모의고사 등급${answers.mockLabel ? ` (${answers.mockLabel})` : ""}`} items={mock} />
                )}
              </div>
            </Block>
          )}

          {report.targets.length > 0 && (
            <section>
              <h2 className="break-after-avoid t6-bold text-fg-neutral">지망별 진단</h2>
              <ul className="mt-x3 flex flex-col gap-x3">
                {report.targets.map((t, i) => (
                  <li key={i} className="break-inside-avoid rounded-r4 border border-stroke-neutral-muted p-x4">
                    <div className="flex items-start justify-between gap-x3">
                      <div className="min-w-0">
                        <p className="t3-bold text-fg-neutral-subtle">{TARGET_LABELS[i]}</p>
                        <p className="mt-x0_5 t5-bold text-fg-neutral">
                          {[t.university, t.department].filter(Boolean).join(" ")}
                          {t.track && ` (${t.track})`}
                        </p>
                      </div>
                      <Badge tone={LEVEL_TONE[t.level]} size="md">
                        {t.level}
                      </Badge>
                    </div>
                    {t.basis && <p className="mt-x3 whitespace-pre-line t5-regular text-fg-neutral">{t.basis}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {opinions.map(([title, body]) => (
            <Block key={title} title={title}>
              <p className="whitespace-pre-line t5-regular text-fg-neutral">{body}</p>
            </Block>
          ))}

          <p className="break-inside-avoid border-t border-stroke-neutral-muted pt-x4 t3-regular text-fg-neutral-subtle">
            입력한 정보와 강한선배가 보유한 자료를 기준으로 작성한 참고 자료입니다. 합격을 보장하지 않으며, 실제 지원은
            상담을 거쳐 정합니다.
          </p>
        </main>
      </div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="break-inside-avoid">
      <h2 className="t6-bold text-fg-neutral">{title}</h2>
      <div className="mt-x3">{children}</div>
    </section>
  );
}

function Scores({ title, items }: { title: string; items: string[][] }) {
  return (
    <div>
      <h3 className="t4-bold text-fg-neutral-muted">{title}</h3>
      <dl className="mt-x2 grid grid-cols-3 gap-x2 sm:grid-cols-6">
        {items.map(([label, value]) => (
          <div key={label} className="rounded-r3 border border-stroke-neutral-muted px-x3 py-x2">
            <dt className="t3-regular text-fg-neutral-subtle">{label}</dt>
            <dd className="t5-bold tabular-nums text-fg-neutral">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
