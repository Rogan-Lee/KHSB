import { prisma } from "@/lib/prisma";
import { isFullAccess } from "@/lib/roles";
import { formatDate } from "@/lib/utils";
import type { MaterialColumns } from "@/lib/admission/core";
import { MaterialManager } from "@/components/admission/material-manager";
import { requireDashboardSession } from "../../_lib/page-guard";

export const dynamic = "force-dynamic";

export default async function AdmissionMaterialsPage() {
  await requireDashboardSession(isFullAccess);

  // 목록에는 글 본문(body)과 표의 줄(rows)을 싣지 않는다
  const materials = await prisma.admissionMaterial.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      kind: true,
      title: true,
      year: true,
      alwaysUse: true,
      columns: true,
      createdAt: true,
      _count: { select: { rows: true } },
    },
  });

  return (
    <MaterialManager
      materials={materials.map((m) => ({
        id: m.id,
        kind: m.kind === "TABLE" ? "TABLE" : "DOC",
        title: m.title,
        year: m.year,
        alwaysUse: m.alwaysUse,
        rowCount: m._count.rows,
        columnCount: (m.columns as MaterialColumns | null)?.headers?.length ?? 0,
        createdAt: formatDate(m.createdAt),
      }))}
    />
  );
}
