import Link from "next/link";
import { Target } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { isFullAccess } from "@/lib/roles";
import { formatDate } from "@/lib/utils";
import { EmptyState, Notice, PageHeader, StatusBadge, TableCard } from "@/components/backoffice/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CopyLinkButton, NewDiagnosisButton } from "@/components/admission/diagnosis-actions";
import { diagnosisStatus } from "@/components/admission/diagnosis-status";
import { requireDashboardSession } from "../_lib/page-guard";

export const dynamic = "force-dynamic";

export default async function AdmissionPage() {
  await requireDashboardSession(isFullAccess);

  // 목록에는 본문(answers·evidence·report)을 싣지 않는다
  const [items, materialCount] = await Promise.all([
    prisma.admissionDiagnosis.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        token: true,
        name: true,
        grade: true,
        submittedAt: true,
        generatedAt: true,
        confirmedAt: true,
        createdAt: true,
        consultationId: true,
      },
    }),
    prisma.admissionMaterial.count(),
  ]);

  return (
    <>
      <PageHeader
        title="진단서"
        description="입력 링크를 보내면 학생이 적은 희망 대학·성적·교과 활동을 입시 자료와 견주어 진단서 초안을 만들어요. 읽고 고친 뒤 확정하면 학부모께 보낼 수 있어요."
        actions={<NewDiagnosisButton />}
      />

      {materialCount === 0 && (
        <Notice tone="warn" title="입시 자료가 아직 없어요" className="mb-x4">
          자료가 없으면 모든 지망이 &lsquo;자료 없음&rsquo;으로 나와요.{" "}
          <Link href="/admission/materials" className="font-bold underline underline-offset-2">
            입시 자료 넣기
          </Link>
        </Notice>
      )}

      <TableCard>
        {items.length === 0 ? (
          <EmptyState
            icon={Target}
            title="만든 진단서가 없어요"
            description={"면담 상세 화면이나 위의 버튼으로 입력 링크를 만들어\n학생이나 학부모께 보내세요."}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>학생</TableHead>
                <TableHead>상태</TableHead>
                <TableHead>링크 만든 날</TableHead>
                <TableHead>입력한 날</TableHead>
                <TableHead className="text-right">링크</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((d) => {
                const status = diagnosisStatus({ ...d, hasReport: d.generatedAt != null });
                return (
                  <TableRow key={d.id}>
                    <TableCell>
                      <Link href={`/admission/${d.id}`} className="t4-bold text-fg-neutral underline-offset-2 hover:underline">
                        {d.name}
                      </Link>
                      {d.grade && <span className="ml-x1_5 text-fg-neutral-subtle">{d.grade}</span>}
                      {d.consultationId && (
                        <Link
                          href={`/consultations/${d.consultationId}`}
                          className="ml-x2 t3-regular text-fg-neutral-subtle underline underline-offset-2"
                        >
                          면담
                        </Link>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </TableCell>
                    <TableCell className="tabular-nums text-fg-neutral-subtle">{formatDate(d.createdAt)}</TableCell>
                    <TableCell className="tabular-nums text-fg-neutral-subtle">
                      {d.submittedAt ? formatDate(d.submittedAt) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {d.submittedAt ? (
                        <Link href={`/admission/${d.id}`} className="t4-medium text-fg-brand">
                          진단서 보기
                        </Link>
                      ) : (
                        <CopyLinkButton path={`/dx/${d.token}`} label="입력 링크 복사" />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </TableCard>
    </>
  );
}
