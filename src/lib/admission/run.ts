import { prisma } from "@/lib/prisma";
import { groqChat } from "@/lib/groq";
import { buildDiagnosisMessages } from "@/lib/admission/prompt";
import {
  buildEvidence,
  normalizeAnswers,
  parseReport,
  univKey,
  type MaterialColumns,
} from "@/lib/admission/core";

/**
 * 진단서 초안을 만든다: 지망 대학에 맞는 자료를 골라 스냅샷으로 남기고, AI 가 쓴 글을 report 에 넣는다.
 * 확정한 진단서는 건드리지 않는다. "use server" 파일이 아니라 권한 검사는 부르는 쪽이 한다.
 */
export async function runDiagnosis(id: string, actorId: string | null): Promise<"done" | "not-ready"> {
  const diagnosis = await prisma.admissionDiagnosis.findUnique({
    where: { id },
    select: { grade: true, answers: true, submittedAt: true, confirmedAt: true },
  });
  if (!diagnosis?.submittedAt || diagnosis.confirmedAt) return "not-ready";

  const answers = normalizeAnswers(diagnosis.answers);
  const keys = answers.targets.filter((t) => t.university).map((t) => univKey(t.university));
  const [rows, docs] = await Promise.all([
    prisma.admissionRow.findMany({
      where: { univKey: { in: keys } },
      select: { materialId: true, univKey: true, department: true, track: true, cells: true },
      orderBy: { id: "asc" },
      take: 2000,
    }),
    prisma.admissionMaterial.findMany({
      where: { kind: "DOC" },
      select: { id: true, title: true, body: true, alwaysUse: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const materials = await prisma.admissionMaterial.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.materialId))] } },
    select: { id: true, title: true, year: true, columns: true },
    orderBy: [{ year: "desc" }, { createdAt: "desc" }],
  });

  const evidence = buildEvidence(
    answers,
    materials.map((m) => ({ ...m, columns: m.columns as MaterialColumns })),
    rows.map((r) => ({ ...r, cells: r.cells as string[] })),
    docs.map((d) => ({ ...d, body: d.body ?? "" })),
  );

  const raw = await groqChat({
    feature: "입시 진단서",
    actorId,
    messages: buildDiagnosisMessages({ grade: diagnosis.grade, answers, evidence }),
    options: { temperature: 0.3, max_tokens: 3000, response_format: { type: "json_object" } },
  });

  // 만드는 사이에 원장님이 확정했으면 덮어쓰지 않는다
  await prisma.admissionDiagnosis.updateMany({
    where: { id, confirmedAt: null },
    data: { evidence, report: parseReport(raw, evidence), generatedAt: new Date() },
  });
  return "done";
}
