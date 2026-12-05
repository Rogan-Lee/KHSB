"use client";

// 입시 자료를 넣는 창 두 개 — 표(엑셀에서 복사해 붙여넣기)와 글(전형 분석·판단 기준).

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Switch } from "seed-design/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, inputBaseClass } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { FormActions, FormField, Skeleton } from "@/components/backoffice/ui";
import { cn } from "@/lib/utils";
import {
  appendMaterialRows,
  createTableMaterial,
  deleteMaterial,
  getDocBody,
  saveDocMaterial,
} from "@/actions/admission";
import { fillDown, guessColumns, parseTable, type ColumnMap } from "@/lib/admission/core";

// 서버(src/actions/admission.ts)와 같은 한도
const MAX_COLS = 40;
const MAX_DOC_CHARS = 200_000;
const CHUNK = 500;
const PREVIEW_ROWS = 5;

const SAVE_FAILED = "자료를 저장하지 못했어요. 잠시 후 다시 시도해 주세요";
const LOAD_FAILED = "내용을 불러오지 못했어요";

// 휴대폰에서 입력칸 글자가 16px 보다 작으면 iOS 가 화면을 확대한다
const FIELD_TEXT = "t5-regular md:t4-regular";

const count = (n: number) => n.toLocaleString("ko-KR");
const toYear = (v: string) => (v.trim() ? Number(v) : null);

function basicsError(title: string, year: string): string | null {
  if (!title.trim()) return "자료 이름을 입력하세요";
  if (year.trim() && !/^20\d\d$/.test(year.trim())) return "기준 학년도는 2026처럼 네 자리 숫자로 입력하세요";
  return null;
}

// 한글 엑셀의 CSV 나 메모장 글은 EUC-KR 로 저장된 것이 많다 (students/csv-import.tsx 와 같은 대응)
// ponytail: 엑셀 "유니코드 텍스트"(UTF-16)는 못 읽는다. 그때는 표를 복사해 붙여넣으면 된다
async function readTextFile(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

/** 휴대폰 키보드가 입력칸을 가리지 않게 */
const keepInView = (e: React.FocusEvent<HTMLElement>) => e.target.scrollIntoView?.({ block: "nearest" });

/** 두 창에 똑같이 들어가는 이름 · 기준 학년도 칸 */
function BasicFields({
  title,
  year,
  onTitle,
  onYear,
  placeholder,
  disabled,
}: {
  title: string;
  year: string;
  onTitle: (v: string) => void;
  onYear: (v: string) => void;
  placeholder: string;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-col gap-x4 sm:flex-row">
      <FormField label="이름" htmlFor="material-title" required className="min-w-0 flex-1">
        <Input
          id="material-title"
          type="text"
          value={title}
          onChange={(e) => onTitle(e.target.value)}
          maxLength={80}
          aria-required
          autoComplete="off"
          enterKeyHint="next"
          placeholder={placeholder}
          disabled={disabled}
          className={FIELD_TEXT}
        />
      </FormField>
      <FormField label="기준 학년도" htmlFor="material-year" className="sm:w-40">
        <Input
          id="material-year"
          type="text"
          inputMode="numeric"
          value={year}
          onChange={(e) => onYear(e.target.value)}
          maxLength={4}
          autoComplete="off"
          enterKeyHint="done"
          placeholder="예: 2026"
          disabled={disabled}
          className={cn(FIELD_TEXT, "tabular-nums")}
        />
      </FormField>
    </div>
  );
}

// ─────────────── 표 자료 ───────────────

const COLUMN_FIELDS: { key: keyof ColumnMap; label: string; hint?: string }[] = [
  { key: "university", label: "대학 이름 열" },
  { key: "department", label: "학과(모집단위) 열" },
  { key: "track", label: "전형 열" },
  { key: "gradeCut", label: "등급 기준 열", hint: "학생 내신 평균과 견줄 열이에요. 보통 70% 컷 등급을 골라요." },
];

export function TableMaterialDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  // 줄이 만 개를 넘기도 해서 입력칸에 담지 않고 읽은 결과만 들고 있는다 (화면에는 앞의 몇 줄만 그린다)
  const [table, setTable] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<ColumnMap>({ university: 0, department: null, track: null, gradeCut: null });
  const [readError, setReadError] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const saving = progress != null;

  /** 붙여넣거나 파일에서 읽은 글을 표로 바꾼다. 첫 줄이 머리글 */
  function load(text: string) {
    if (saving) return;
    const [headers, ...rows] = parseTable(text);
    setTable(null);
    if (!headers || rows.length === 0) {
      return setReadError("표를 읽지 못했어요. 머리글 줄과 그 아래 줄을 함께 복사해 주세요");
    }
    if (headers.length > MAX_COLS) {
      return setReadError(
        `열이 ${headers.length}개예요. ${MAX_COLS}개까지 넣을 수 있어요. 필요한 열만 골라서 다시 복사해 주세요`,
      );
    }
    setReadError("");
    setTable({ headers, rows });
    setMap(guessColumns(headers));
  }

  async function save() {
    const error = basicsError(title, year) ?? (table ? null : "표를 붙여넣으세요");
    if (error || !table) return void toast.error(error);

    const rows = fillDown(table.rows, map);
    const total = rows.length;
    let id = "";
    let added = 0;
    // 돌려주는 값 = 실패한 이유 (없으면 성공)
    const upload = async (): Promise<string | null> => {
      const created = await createTableMaterial({ title, year: toYear(year), headers: table.headers, map });
      if (!created.ok) return created.error;
      if (!created.data) return SAVE_FAILED;
      id = created.data.id;
      for (let i = 0; i < total; i += CHUNK) {
        const res = await appendMaterialRows(id, rows.slice(i, i + CHUNK));
        if (!res.ok) return res.error;
        added += res.data?.added ?? 0;
        setProgress({ done: Math.min(i + CHUNK, total), total });
      }
      // 서버는 대학 이름이 빈 줄을 빼고 넣는다
      return added === 0 ? "대학 이름 열에 내용이 없어요. 열을 다시 골라 주세요" : null;
    };

    setProgress({ done: 0, total });
    // ponytail: 올리는 중에 탭을 닫으면 일부만 올라간 자료가 남는다 (목록에서 지우고 다시 넣는다).
    // 자주 생기면 서버에 "올리는 중" 상태를 두고 끝났을 때만 쓰게 할 것
    const failed = await upload().catch(() => SAVE_FAILED);
    if (failed) {
      if (id) await deleteMaterial(id).catch(() => {});
      toast.error(failed);
      return setProgress(null);
    }
    toast.success("자료를 저장했어요", {
      description: added < total ? `대학 이름이 빈 ${count(total - added)}줄은 뺐어요` : undefined,
    });
    router.refresh();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>표 자료 추가</DialogTitle>
          <DialogDescription>올린 표는 고칠 수 없어요. 바꾸려면 삭제하고 다시 넣어 주세요.</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-x4"
          onFocus={keepInView}
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving) save();
          }}
        >
          <BasicFields
            title={title}
            year={year}
            onTitle={setTitle}
            onYear={setYear}
            placeholder="예: 2026학년도 수시 입결"
            disabled={saving}
          />

          {/* 붙여넣은 글은 입력칸에 넣지 않고 여기서 바로 읽는다 */}
          <div
            tabIndex={0}
            onPaste={(e) => {
              e.preventDefault();
              load(e.clipboardData.getData("text/plain"));
            }}
            className="flex flex-col items-center gap-x3 rounded-r3 border border-dashed border-stroke-neutral-weak bg-bg-layer-fill px-x4 py-x6 text-center outline-none focus:border-solid focus:border-stroke-neutral-contrast"
          >
            <p className="t4-regular text-fg-neutral-muted">
              엑셀에서 표를 머리글 줄부터 복사해 여기에 붙여넣으세요 (Ctrl+V)
            </p>
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={saving}>
              파일에서 가져오기
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) readTextFile(file).then(load, () => setReadError("파일을 읽지 못했어요"));
              }}
            />
          </div>
          {readError && (
            <p role="alert" className="t3-regular text-fg-critical">
              {readError}
            </p>
          )}

          {table && (
            <>
              <div aria-live="polite">
                <p className="t4-medium text-fg-neutral">{count(table.rows.length)}줄을 읽었어요</p>
                <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">
                  {table.rows.length > PREVIEW_ROWS && `아래는 앞의 ${PREVIEW_ROWS}줄이에요. `}
                  다시 붙여넣으면 새 표로 바뀌어요.
                </p>
              </div>
              <div className="overflow-hidden rounded-r3 border border-stroke-neutral-muted">
                <Table className="t3-regular">
                  <TableHeader>
                    <TableRow>
                      {table.headers.map((h, i) => (
                        <TableHead key={i}>{h || `${i + 1}번째 열`}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {table.rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                      <TableRow key={i}>
                        {row.map((cell, j) => (
                          <TableCell key={j} className="h-auto max-w-48 truncate whitespace-nowrap py-x2">
                            {cell}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="grid grid-cols-1 gap-x4 sm:grid-cols-2">
                {COLUMN_FIELDS.map((f) => (
                  <FormField
                    key={f.key}
                    label={f.label}
                    htmlFor={`material-col-${f.key}`}
                    required={f.key === "university"}
                    hint={f.hint}
                  >
                    <select
                      id={`material-col-${f.key}`}
                      className={cn(inputBaseClass, "h-10 border-0 pr-x2", FIELD_TEXT)}
                      value={map[f.key] ?? ""}
                      onChange={(e) =>
                        setMap({ ...map, [f.key]: e.target.value === "" ? null : Number(e.target.value) })
                      }
                      disabled={saving}
                    >
                      {/* 대학 이름 열은 꼭 있어야 해서 "없음"을 두지 않는다 */}
                      {f.key !== "university" && <option value="">없음</option>}
                      {table.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `${i + 1}번째 열`}
                        </option>
                      ))}
                    </select>
                  </FormField>
                ))}
              </div>
            </>
          )}

          <FormActions>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              취소
            </Button>
            <Button type="submit" disabled={saving} className="tabular-nums">
              {progress ? `${count(progress.done)} / ${count(progress.total)}줄 올리는 중` : "저장"}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────── 글 자료 ───────────────

export function DocMaterialDialog({
  material,
  onClose,
}: {
  /** 있으면 수정, 없으면 새로 넣기 */
  material?: { id: string; title: string; year: number | null; alwaysUse: boolean };
  onClose: () => void;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const id = material?.id;
  const [title, setTitle] = useState(material?.title ?? "");
  const [year, setYear] = useState(material?.year ? String(material.year) : "");
  const [alwaysUse, setAlwaysUse] = useState(material?.alwaysUse ?? false);
  // 본문은 목록에 싣지 않아서 고칠 때 따로 읽는다. null = 읽는 중
  const [body, setBody] = useState<string | null>(id ? null : "");
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    getDocBody(id)
      .then((res) => {
        if (!alive) return;
        if (res.ok && res.data) setBody(res.data.body);
        else setLoadError(res.ok ? LOAD_FAILED : res.error);
      })
      .catch(() => alive && setLoadError(LOAD_FAILED));
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  async function save() {
    const error = basicsError(title, year) ?? (body?.trim() ? null : "자료 내용을 입력하세요");
    if (error || body == null) return void toast.error(error);
    setSaving(true);
    try {
      const res = await saveDocMaterial({ id, title, year: toYear(year), body, alwaysUse });
      if (!res.ok) return void toast.error(res.error);
      toast.success("자료를 저장했어요");
      router.refresh();
      onClose();
    } catch {
      toast.error(SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-2xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{id ? "글 자료 수정" : "글 자료 추가"}</DialogTitle>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-x4"
          onFocus={keepInView}
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving) save();
          }}
        >
          <BasicFields
            title={title}
            year={year}
            onTitle={setTitle}
            onYear={setYear}
            placeholder="예: 학생부종합전형 판단 기준"
            disabled={saving}
          />

          <FormField
            label="내용"
            htmlFor="material-body"
            required
            error={loadError || undefined}
            hint={body != null ? `${count(body.length)} / ${count(MAX_DOC_CHARS)}자` : undefined}
          >
            {loadError ? (
              <Button
                type="button"
                variant="outline"
                className="self-start"
                onClick={() => {
                  setLoadError("");
                  setAttempt((n) => n + 1);
                }}
              >
                다시 불러오기
              </Button>
            ) : body == null ? (
              <div aria-busy="true" aria-label="내용을 불러오는 중">
                <Skeleton className="h-72 w-full" />
              </div>
            ) : (
              <Textarea
                id="material-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={MAX_DOC_CHARS}
                aria-required
                autoComplete="off"
                enterKeyHint="enter"
                placeholder="전형 분석, 상담 자료, 판단 기준 등을 붙여넣으세요"
                disabled={saving}
                className={cn("min-h-72", FIELD_TEXT)}
              />
            )}
          </FormField>

          {body != null && (
            <div>
              <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={saving}>
                파일에서 가져오기
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.md"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  readTextFile(file).then(
                    (text) =>
                      text.length > MAX_DOC_CHARS
                        ? toast.error(`글이 너무 길어요. ${count(MAX_DOC_CHARS)}자까지 넣을 수 있어요`)
                        : setBody(text),
                    () => toast.error("파일을 읽지 못했어요"),
                  );
                }}
              />
            </div>
          )}

          <div className="flex flex-col gap-x1_5">
            <Switch label="모든 진단에 참고" checked={alwaysUse} onCheckedChange={setAlwaysUse} disabled={saving} />
            <p className="t3-regular text-fg-neutral-subtle">
              판단 기준처럼 대학 이름이 없어도 늘 참고할 글에 켜세요. 꺼 두면 지망 대학 이름이 나온 부분만 참고해요.
            </p>
          </div>

          <FormActions>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              취소
            </Button>
            <Button type="submit" disabled={saving || body == null}>
              {saving ? "저장 중…" : "저장"}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
