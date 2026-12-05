"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight, Copy, Plus, Target, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/backoffice/confirm-dialog";
import { FormActions, FormField, IconTile, StatusBadge, type Tone } from "@/components/backoffice/ui";
import { createDiagnosis, deleteDiagnosis } from "@/actions/admission";

/** 공개 링크를 지금 접속한 주소 기준으로 복사한다 (path 는 /dx/… 로 시작) */
export function CopyLinkButton({ path, label = "링크 복사" }: { path: string; label?: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(`${window.location.origin}${path}`);
          toast.success("링크를 복사했어요");
        } catch {
          toast.error("링크를 복사하지 못했습니다");
        }
      }}
    >
      <Copy aria-hidden />
      {label}
    </Button>
  );
}

/** 면담 없이 진단서만 따로 만들 때 */
export function NewDiagnosisButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("");
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await createDiagnosis({ name, grade });
      if (!res.ok) return void toast.error(res.error);
      setOpen(false);
      router.push(`/admission/${res.data!.id}`);
    });
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        입력 링크 만들기
      </Button>
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>입력 링크 만들기</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="flex flex-col gap-x4">
            <FormField label="학생 이름" htmlFor="dx-name" required>
              <Input
                id="dx-name"
                type="text"
                className="max-md:t5-regular"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={30}
                required
                autoComplete="off"
                enterKeyHint="next"
              />
            </FormField>
            <FormField label="학년" htmlFor="dx-grade" hint="예: 고2">
              <Input
                id="dx-grade"
                type="text"
                className="max-md:t5-regular"
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                maxLength={20}
                autoComplete="off"
                enterKeyHint="done"
              />
            </FormField>
            <FormActions>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                취소
              </Button>
              <Button type="submit" disabled={pending || !name.trim()}>
                {pending ? "만드는 중…" : "만들기"}
              </Button>
            </FormActions>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DeleteDiagnosisButton({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden />
        삭제
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="이 진단서를 삭제할까요?"
        description="학생이 입력한 내용과 진단서가 함께 지워지고, 보낸 링크는 더 열리지 않아요."
        confirmLabel="삭제"
        destructive
        pending={pending}
        onConfirm={() =>
          start(async () => {
            const res = await deleteDiagnosis(id);
            if (!res.ok) return void toast.error(res.error);
            toast.success("진단서를 삭제했어요");
            router.push("/admission");
          })
        }
      />
    </>
  );
}

/** 면담 상세의 한 줄 — 입력 링크를 만들고, 만든 뒤에는 상태와 진단서로 가는 길을 보여 준다 */
export function ConsultationDiagnosisPanel({
  consultationId,
  diagnosis,
}: {
  consultationId: string;
  diagnosis: { id: string; token: string; submitted: boolean; status: { label: string; tone: Tone; hint: string } } | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const box =
    "flex w-full flex-wrap items-center gap-x3 rounded-r4 border border-stroke-neutral-muted bg-bg-layer-default px-x5 py-x4";

  if (!diagnosis) {
    return (
      <div className={box}>
        <IconTile icon={Target} tone="info" size={40} />
        <div className="min-w-48 flex-1">
          <p className="t4-bold text-fg-neutral">입시 진단서</p>
          <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">
            상담 전에 희망 대학·성적·교과 활동을 받아 입시 자료와 견준 진단서 초안을 만들어요
          </p>
        </div>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await createDiagnosis({ consultationId });
              if (!res.ok) return void toast.error(res.error);
              router.refresh();
            })
          }
        >
          {pending ? "만드는 중…" : "입력 링크 만들기"}
        </Button>
      </div>
    );
  }

  return (
    <div className={box}>
      <IconTile icon={Target} tone="info" size={40} />
      <div className="min-w-48 flex-1">
        <p className="flex items-center gap-x2 t4-bold text-fg-neutral">
          입시 진단서
          <StatusBadge tone={diagnosis.status.tone}>{diagnosis.status.label}</StatusBadge>
        </p>
        <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">{diagnosis.status.hint}</p>
      </div>
      {!diagnosis.submitted && <CopyLinkButton path={`/dx/${diagnosis.token}`} label="입력 링크 복사" />}
      <Button variant="outline" size="sm" asChild>
        <Link href={`/admission/${diagnosis.id}`}>
          진단서 보기
          <ChevronRight aria-hidden />
        </Link>
      </Button>
    </div>
  );
}
