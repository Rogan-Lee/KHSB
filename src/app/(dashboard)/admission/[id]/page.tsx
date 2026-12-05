import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isFullAccess } from "@/lib/roles";
import { formatDateTime } from "@/lib/utils";
import { DescriptionList, PageHeader, Section, StatusBadge } from "@/components/backoffice/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CopyLinkButton, DeleteDiagnosisButton } from "@/components/admission/diagnosis-actions";
import { DiagnosisEditor } from "@/components/admission/diagnosis-editor";
import { diagnosisStatus } from "@/components/admission/diagnosis-status";
import {
  MOCK_SUBJECTS,
  SEMESTERS,
  TARGET_LABELS,
  gapLabel,
  internalAverage,
  normalizeAnswers,
  type DiagnosisReport,
  type Evidence,
} from "@/lib/admission/core";
import { requireDashboardSession } from "../../_lib/page-guard";

export const dynamic = "force-dynamic";
// 초안 만들기(AI 호출)가 이 화면의 서버 액션으로 돈다
export const maxDuration = 60;

export default async function AdmissionDiagnosisPage({ params }: { params: Promise<{ id: string }> }) {
  await requireDashboardSession(isFullAccess);
  const { id } = await params;

  const d = await prisma.admissionDiagnosis.findUnique({ where: { id } });
  if (!d) notFound();

  const report = d.report as DiagnosisReport | null;
  const evidence = d.evidence as Evidence | null;
  const status = diagnosisStatus({ ...d, hasReport: report != null });
  const answers = d.submittedAt ? normalizeAnswers(d.answers) : null;
  const avg = answers ? internalAverage(answers) : null;
  const filled = (keys: readonly string[], values: Record<string, string>) =>
    keys.filter((k) => values[k]).map((k) => `${k} ${values[k]}`).join(" · ") || "—";

  return (
    <>
      <PageHeader
        back={{ href: "/admission", label: "진단서" }}
        title={d.name}
        meta={<StatusBadge tone={status.tone} size="large">{status.label}</StatusBadge>}
        description={
          <>
            {d.grade ? `${d.grade} · ` : ""}
            {status.hint}
            {d.consultationId && (
              <>
                {" · "}
                <Link href={`/consultations/${d.consultationId}`} className="underline underline-offset-2">
                  면담 기록
                </Link>
              </>
            )}
          </>
        }
        actions={<DeleteDiagnosisButton id={d.id} />}
      />

      <div className="flex flex-col gap-x6">
        {!answers && (
          <Section
            title="입력 링크"
            description="학생이나 학부모가 이 링크에서 희망 대학·성적·교과 활동을 한 번 제출해요."
            actions={<CopyLinkButton path={`/dx/${d.token}`} label="입력 링크 복사" />}
          />
        )}

        {answers && (
          <Section title="학생이 입력한 내용" description={d.submittedAt ? `${formatDateTime(d.submittedAt)} 제출` : undefined}>
            <DescriptionList
              cols={3}
              items={[
                { label: "학교", value: answers.school || "—" },
                {
                  label: "내신 평균 등급",
                  value: `${filled(SEMESTERS, answers.internal)}${avg != null ? ` (전체 ${avg})` : ""}`,
                },
                {
                  label: `모의고사 등급${answers.mockLabel ? ` · ${answers.mockLabel}` : ""}`,
                  value: filled(MOCK_SUBJECTS, answers.mock),
                },
                ...answers.targets
                  .map((t, i) => ({
                    label: TARGET_LABELS[i],
                    value: t.university ? `${t.university} ${t.department}${t.track ? ` (${t.track})` : ""}` : "",
                  }))
                  .filter((t) => t.value),
                { label: "희망 진로", value: answers.career || "—", full: true },
                {
                  label: "교과 활동",
                  value: <span className="whitespace-pre-line">{answers.activities || "—"}</span>,
                  full: true,
                },
                {
                  label: "상담에서 묻고 싶은 것",
                  value: <span className="whitespace-pre-line">{answers.concerns || "—"}</span>,
                  full: true,
                },
              ]}
            />
          </Section>
        )}

        {answers && (
          <Section title="진단서">
            {/* 초안을 다시 만들면 key 가 바뀌어 편집기가 새 내용으로 다시 그려진다 */}
            <DiagnosisEditor
              key={d.generatedAt?.toISOString() ?? "none"}
              id={d.id}
              initial={report}
              confirmed={d.confirmedAt != null}
              shareToken={d.shareToken}
            />
          </Section>
        )}

        {evidence && (
          <Section
            title="근거 자료"
            description="초안을 만들 때 쓴 입시 자료 원문이에요. 학부모가 보는 진단서에는 나오지 않아요."
          >
            <div className="flex flex-col gap-x6">
              {evidence.targets.map((t, i) => (
                <div key={i} className="flex flex-col gap-x2">
                  <p className="t4-bold text-fg-neutral">
                    {TARGET_LABELS[i]} · {t.target.university} {t.target.department}
                    {t.target.track && <span className="ml-x1 t4-regular text-fg-neutral-subtle">({t.target.track})</span>}
                  </p>
                  {t.tables.length === 0 ? (
                    <p className="t4-regular text-fg-neutral-subtle">보유 자료에 없어요.</p>
                  ) : (
                    <>
                      {!t.exactDepartment && (
                        <p className="t3-regular text-fg-warning">
                          학과가 일치하는 줄이 없어 같은 대학의 다른 줄을 썼어요.
                        </p>
                      )}
                      {t.tables.map((table) => (
                        <div key={table.materialId} className="overflow-x-auto rounded-r3 border border-stroke-neutral-muted">
                          <p className="border-b border-stroke-neutral-muted bg-bg-layer-fill px-x3 py-x2 t3-medium text-fg-neutral-subtle">
                            {table.title}
                            {table.year ? ` · ${table.year}학년도` : ""}
                          </p>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                {table.headers.map((h, c) => (
                                  <TableHead key={c} className="whitespace-nowrap">
                                    {h}
                                  </TableHead>
                                ))}
                                {table.gradeCut != null && (
                                  <TableHead className="whitespace-nowrap">
                                    내신 평균{evidence.internalAvg != null ? ` ${evidence.internalAvg}` : ""}과의 차이 ({table.headers[table.gradeCut]} 기준)
                                  </TableHead>
                                )}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {table.rows.map((row, r) => (
                                <TableRow key={r}>
                                  {row.cells.map((cell, c) => (
                                    <TableCell key={c} className="whitespace-nowrap tabular-nums">
                                      {cell}
                                    </TableCell>
                                  ))}
                                  {table.gradeCut != null && (
                                    <TableCell
                                      className={`whitespace-nowrap tabular-nums ${
                                        row.gap == null ? "text-fg-neutral-subtle" : row.gap <= 0 ? "text-fg-positive" : "text-fg-critical"
                                      }`}
                                    >
                                      {gapLabel(row.gap) || "—"}
                                    </TableCell>
                                  )}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              ))}

              {evidence.docs.length > 0 && (
                <div className="flex flex-col gap-x2">
                  <p className="t4-bold text-fg-neutral">참고한 글 자료</p>
                  {evidence.docs.map((doc) => (
                    <details key={doc.materialId} className="rounded-r3 border border-stroke-neutral-muted px-x4 py-x3">
                      <summary className="flex min-h-11 cursor-pointer items-center t4-medium text-fg-neutral">
                        {doc.title}
                      </summary>
                      <p className="mt-x2 whitespace-pre-line t4-regular text-fg-neutral-subtle">{doc.excerpt}</p>
                    </details>
                  ))}
                </div>
              )}
            </div>
          </Section>
        )}
      </div>
    </>
  );
}
