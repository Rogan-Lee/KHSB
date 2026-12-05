"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isFullAccess } from "@/lib/roles";
import { createOpaqueToken } from "@/lib/auth-tokens";
import { runDiagnosis } from "@/lib/admission/run";
import { normalizeAnswers, normalizeReport, univKey, type ColumnMap } from "@/lib/admission/core";

// 이 파일의 export 는 모두 공개 엔드포인트다. 직원용은 staff() 로, 공개 폼(submitIntake)은 입력 링크 토큰으로 확인한다.

type Result<T = void> = { ok: true; data?: T } | { ok: false; error: string };

const FORBIDDEN = { ok: false, error: "권한이 없습니다" } as const;
const NOT_FOUND = { ok: false, error: "진단서를 찾을 수 없습니다" } as const;

/** 입시 자료·진단서는 원장·관리자만 다룬다 */
async function staff() {
  const session = await auth();
  return session?.user && isFullAccess(session.user.role) ? session.user : null;
}

// ─────────────── 입시 자료 ───────────────

const MAX_COLS = 40;
const MAX_ROWS_PER_CALL = 1000;
const MAX_DOC_CHARS = 200_000;
const cut = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const yearOf = (v: unknown) => (typeof v === "number" && v >= 2000 && v <= 2100 ? Math.trunc(v) : null);
const colOf = (v: unknown, width: number) => (typeof v === "number" && v >= 0 && v < width ? Math.trunc(v) : null);

export async function createTableMaterial(input: {
  title: string;
  year: number | null;
  headers: string[];
  map: ColumnMap;
}): Promise<Result<{ id: string }>> {
  const user = await staff();
  if (!user) return FORBIDDEN;
  const title = cut(input.title, 80);
  const headers = Array.isArray(input.headers) ? input.headers.slice(0, MAX_COLS).map((h) => cut(h, 60)) : [];
  const university = colOf(input.map?.university, headers.length);
  if (!title) return { ok: false, error: "자료 이름을 입력하세요" };
  if (university == null) return { ok: false, error: "대학 이름이 있는 열을 고르세요" };
  const map: ColumnMap = {
    university,
    department: colOf(input.map.department, headers.length),
    track: colOf(input.map.track, headers.length),
    gradeCut: colOf(input.map.gradeCut, headers.length),
  };
  const material = await prisma.admissionMaterial.create({
    data: { kind: "TABLE", title, year: yearOf(input.year), columns: { headers, map }, createdById: user.id },
    select: { id: true },
  });
  revalidatePath("/admission/materials");
  return { ok: true, data: { id: material.id } };
}

/** 표의 줄을 나눠서 올린다 (서버 액션 본문 크기 한도 때문에 화면이 1,000줄씩 끊어 보낸다) */
export async function appendMaterialRows(materialId: string, rows: string[][]): Promise<Result<{ added: number }>> {
  if (!(await staff())) return FORBIDDEN;
  const material = await prisma.admissionMaterial.findUnique({
    where: { id: String(materialId) },
    select: { id: true, kind: true, columns: true },
  });
  if (!material || material.kind !== "TABLE") return { ok: false, error: "자료를 찾을 수 없습니다" };
  if (!Array.isArray(rows) || rows.length > MAX_ROWS_PER_CALL) return { ok: false, error: "한 번에 올릴 수 있는 줄 수를 넘었습니다" };

  const { headers, map } = material.columns as { headers: string[]; map: ColumnMap };
  const data = rows
    .filter((r) => Array.isArray(r))
    .map((r) => headers.map((_, i) => cut(r[i], 200)))
    .filter((cells) => cells[map.university])
    .map((cells) => ({
      materialId: material.id,
      univKey: univKey(cells[map.university]),
      department: map.department == null ? null : cells[map.department] || null,
      track: map.track == null ? null : cells[map.track] || null,
      cells,
    }));
  if (data.length) await prisma.admissionRow.createMany({ data });
  // 목록은 다 올린 뒤 화면이 한 번 새로 읽는다 (묶음마다 다시 읽지 않게 여기서는 revalidate 하지 않는다)
  return { ok: true, data: { added: data.length } };
}

export async function saveDocMaterial(input: {
  id?: string;
  title: string;
  year: number | null;
  body: string;
  alwaysUse: boolean;
}): Promise<Result> {
  const user = await staff();
  if (!user) return FORBIDDEN;
  const title = cut(input.title, 80);
  const body = cut(input.body, MAX_DOC_CHARS);
  if (!title) return { ok: false, error: "자료 이름을 입력하세요" };
  if (!body) return { ok: false, error: "자료 내용을 입력하세요" };
  const data = { title, year: yearOf(input.year), body, alwaysUse: input.alwaysUse === true };
  if (input.id) {
    const updated = await prisma.admissionMaterial.updateMany({ where: { id: String(input.id), kind: "DOC" }, data });
    if (!updated.count) return { ok: false, error: "자료를 찾을 수 없습니다" };
  } else {
    await prisma.admissionMaterial.create({ data: { ...data, kind: "DOC", createdById: user.id } });
  }
  revalidatePath("/admission/materials");
  return { ok: true };
}

/** 글 자료 본문 — 목록에서는 싣지 않고 고칠 때만 읽는다 */
export async function getDocBody(id: string): Promise<Result<{ body: string }>> {
  if (!(await staff())) return FORBIDDEN;
  const doc = await prisma.admissionMaterial.findFirst({ where: { id: String(id), kind: "DOC" }, select: { body: true } });
  if (!doc) return { ok: false, error: "자료를 찾을 수 없습니다" };
  return { ok: true, data: { body: doc.body ?? "" } };
}

export async function deleteMaterial(id: string): Promise<Result> {
  if (!(await staff())) return FORBIDDEN;
  await prisma.admissionMaterial.deleteMany({ where: { id: String(id) } });
  revalidatePath("/admission/materials");
  return { ok: true };
}

// ─────────────── 진단서 (직원) ───────────────

function revalidateDiagnosis(id: string, consultationId?: string | null) {
  revalidatePath("/admission");
  revalidatePath(`/admission/${id}`);
  if (consultationId) revalidatePath(`/consultations/${consultationId}`);
}

/** 입력 링크를 만든다. 면담에서 만들면 그 면담의 이름·학년을 쓰고, 면담 하나에 진단서는 하나다 */
export async function createDiagnosis(
  input: { consultationId: string } | { name: string; grade: string },
): Promise<Result<{ id: string }>> {
  const user = await staff();
  if (!user) return FORBIDDEN;

  let name = "";
  let grade: string | null = null;
  let consultationId: string | null = null;
  if ("consultationId" in input) {
    const c = await prisma.directorConsultation.findUnique({
      where: { id: String(input.consultationId) },
      select: {
        id: true,
        prospectName: true,
        prospectGrade: true,
        student: { select: { name: true, grade: true } },
        diagnosis: { select: { id: true } },
      },
    });
    if (!c) return { ok: false, error: "면담 정보를 찾을 수 없습니다" };
    if (c.diagnosis) return { ok: true, data: { id: c.diagnosis.id } };
    name = c.student?.name ?? c.prospectName ?? "";
    grade = c.student?.grade ?? c.prospectGrade;
    consultationId = c.id;
  } else {
    name = cut(input.name, 30);
    grade = cut(input.grade, 20) || null;
  }
  if (!name) return { ok: false, error: "학생 이름을 입력하세요" };

  const created = await prisma.admissionDiagnosis.create({
    data: { token: createOpaqueToken(24), name, grade, consultationId, createdById: user.id },
    select: { id: true },
  });
  revalidateDiagnosis(created.id, consultationId);
  return { ok: true, data: { id: created.id } };
}

/** AI 초안을 (다시) 만든다. 고쳐 둔 내용은 덮어쓴다 — 화면에서 먼저 묻는다 */
export async function generateDiagnosis(id: string): Promise<Result> {
  const user = await staff();
  if (!user) return FORBIDDEN;
  try {
    const result = await runDiagnosis(String(id), user.id);
    if (result === "not-ready") return { ok: false, error: "학생 입력이 아직 없거나 이미 확정한 진단서입니다" };
  } catch (error) {
    console.error("[admission] generate", error);
    return { ok: false, error: "진단서를 만들지 못했습니다. 잠시 후 다시 시도해 주세요" };
  }
  revalidateDiagnosis(String(id));
  return { ok: true };
}

export async function saveDiagnosisReport(id: string, report: unknown): Promise<Result> {
  if (!(await staff())) return FORBIDDEN;
  const updated = await prisma.admissionDiagnosis.updateMany({
    where: { id: String(id), confirmedAt: null, submittedAt: { not: null } },
    data: { report: normalizeReport(report) },
  });
  if (!updated.count) return { ok: false, error: "확정한 진단서는 고칠 수 없습니다. 확정을 풀고 고쳐 주세요" };
  revalidateDiagnosis(String(id));
  return { ok: true };
}

/** 확정하면 학부모가 보는 링크가 열린다. 확정을 풀면 그 링크는 닫히고, 다시 확정하면 새 링크가 나온다 */
export async function setDiagnosisConfirmed(id: string, confirmed: boolean): Promise<Result> {
  if (!(await staff())) return FORBIDDEN;
  const found = await prisma.admissionDiagnosis.findUnique({ where: { id: String(id) }, select: { report: true } });
  if (!found) return NOT_FOUND;
  if (confirmed && !found.report) return { ok: false, error: "진단서 내용이 아직 없습니다" };
  await prisma.admissionDiagnosis.update({
    where: { id: String(id) },
    data: confirmed
      ? { confirmedAt: new Date(), shareToken: createOpaqueToken(24) }
      : { confirmedAt: null, shareToken: null },
  });
  revalidateDiagnosis(String(id));
  return { ok: true };
}

export async function deleteDiagnosis(id: string): Promise<Result> {
  if (!(await staff())) return FORBIDDEN;
  const found = await prisma.admissionDiagnosis.findUnique({ where: { id: String(id) }, select: { consultationId: true } });
  if (!found) return NOT_FOUND;
  await prisma.admissionDiagnosis.delete({ where: { id: String(id) } });
  revalidateDiagnosis(String(id), found.consultationId);
  return { ok: true };
}

// ─────────────── 상담 전 입력 (공개) ───────────────

/**
 * 학생·학부모가 입력 링크에서 한 번 제출한다. 주소의 토큰이 곧 인증이다.
 * 제출하면 닫히고(AI 호출이 링크 하나에 한 번만 돌게), 진단서 초안은 응답을 보낸 뒤에 만든다.
 */
export async function submitIntake(token: string, input: { answers: unknown; consent: boolean }): Promise<Result> {
  if (typeof token !== "string" || token.length < 20) return { ok: false, error: "링크가 올바르지 않습니다" };
  if (input?.consent !== true) return { ok: false, error: "개인정보 수집·이용에 동의해 주세요" };
  const answers = normalizeAnswers(input.answers);
  if (!answers.targets[0].university) return { ok: false, error: "1지망 대학을 입력해 주세요" };

  const now = new Date();
  // 조건을 where 에 넣어 동시에 두 번 눌러도 한 번만 저장된다
  const updated = await prisma.admissionDiagnosis.updateMany({
    where: { token, submittedAt: null },
    data: { answers, consentAt: now, submittedAt: now },
  });
  if (!updated.count) return { ok: false, error: "이미 제출했거나 사용할 수 없는 링크입니다" };

  const found = await prisma.admissionDiagnosis.findUnique({ where: { token }, select: { id: true, consultationId: true } });
  if (found) {
    after(async () => {
      // 실패해도 제출은 남아 있다 — 원장님이 화면에서 "초안 만들기"를 누르면 된다
      await runDiagnosis(found.id, null).catch((error) => console.error("[admission] auto", error));
    });
    revalidateDiagnosis(found.id, found.consultationId);
  }
  return { ok: true };
}
