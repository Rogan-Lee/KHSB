"use client";

// 입시 자료 목록 — 표(입결·배치표)와 글(전형 분석·판단 기준)을 넣고 지운다.
// 표는 올린 뒤 고치지 않는다 (지우고 다시 넣는다). 넣는 창은 material-dialogs.tsx.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FolderOpen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/backoffice/confirm-dialog";
import { EmptyState, PageHeader, StatusBadge, TableCard } from "@/components/backoffice/ui";
import { deleteMaterial } from "@/actions/admission";
import { DocMaterialDialog, TableMaterialDialog } from "./material-dialogs";

export type MaterialItem = {
  id: string;
  kind: "TABLE" | "DOC";
  title: string;
  year: number | null;
  alwaysUse: boolean;
  rowCount: number;
  columnCount: number;
  /** 서버에서 만들어 온 표시용 날짜 */
  createdAt: string;
};

export function MaterialManager({ materials }: { materials: MaterialItem[] }) {
  const router = useRouter();
  const [addingTable, setAddingTable] = useState(false);
  const [doc, setDoc] = useState<MaterialItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<MaterialItem | null>(null);
  const [pending, setPending] = useState(false);

  async function remove() {
    if (!deleting) return;
    setPending(true);
    try {
      const res = await deleteMaterial(deleting.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success("자료를 삭제했어요");
      setDeleting(null);
      router.refresh();
    } catch {
      toast.error("자료를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <PageHeader
        title="입시 자료"
        description="여기 넣은 자료만 진단서의 근거로 쓰여요. 자료에 없는 대학은 진단서에 '자료 없음'으로 나와요."
        actions={
          <>
            <Button onClick={() => setAddingTable(true)}>
              <Plus aria-hidden />표 자료 추가
            </Button>
            <Button variant="outline" onClick={() => setDoc("new")}>
              <Plus aria-hidden />글 자료 추가
            </Button>
          </>
        }
      />

      <TableCard>
        {materials.length === 0 ? (
          <EmptyState
            icon={FolderOpen}
            title="넣은 자료가 없어요"
            description="입결·배치표는 엑셀에서 표를 복사해 붙여넣고, 전형 분석이나 판단 기준은 글로 넣어 주세요."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>종류</TableHead>
                <TableHead>이름</TableHead>
                <TableHead>기준 학년도</TableHead>
                <TableHead>내용</TableHead>
                <TableHead>등록일</TableHead>
                <TableHead>
                  <span className="sr-only">관리</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {materials.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    <StatusBadge tone={m.kind === "TABLE" ? "info" : "gray"}>{m.kind === "TABLE" ? "표" : "글"}</StatusBadge>
                  </TableCell>
                  <TableCell className="min-w-48 t4-medium">{m.title}</TableCell>
                  <TableCell className="whitespace-nowrap text-fg-neutral-subtle">{m.year}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {m.kind === "TABLE"
                      ? `${m.rowCount.toLocaleString("ko-KR")}줄 · 열 ${m.columnCount}개`
                      : m.alwaysUse && <StatusBadge tone="brand">항상 참고</StatusBadge>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-fg-neutral-subtle">{m.createdAt}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-x2">
                      {m.kind === "DOC" && (
                        <Button variant="outline" onClick={() => setDoc(m)}>
                          수정
                        </Button>
                      )}
                      <Button variant="outline" onClick={() => setDeleting(m)}>
                        삭제
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </TableCard>

      {addingTable && <TableMaterialDialog onClose={() => setAddingTable(false)} />}
      {doc && <DocMaterialDialog material={doc === "new" ? undefined : doc} onClose={() => setDoc(null)} />}
      <ConfirmDialog
        open={deleting != null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="이 자료를 삭제할까요?"
        description="이미 만든 진단서는 그대로 남아요."
        confirmLabel="삭제"
        pendingLabel="삭제 중…"
        destructive
        pending={pending}
        onConfirm={remove}
      />
    </>
  );
}
