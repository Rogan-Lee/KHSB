"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/backoffice/confirm-dialog";
import { EmptyState, FormActions, FormField, Notice } from "@/components/backoffice/ui";
import { CopyLinkButton } from "@/components/admission/diagnosis-actions";
import { generateDiagnosis, saveDiagnosisReport, setDiagnosisConfirmed } from "@/actions/admission";
import { LEVELS, TARGET_LABELS, type DiagnosisReport, type Level } from "@/lib/admission/core";

const FIELDS = [
  { key: "summary", label: "종합 의견", hint: undefined },
  { key: "strategy", label: "전형 전략", hint: undefined },
  { key: "activities", label: "교과 활동", hint: undefined },
  { key: "questions", label: "상담 때 확인할 것", hint: "원장님만 보는 메모예요. 학부모가 보는 진단서에는 나오지 않아요." },
] as const;

/** 진단서 초안을 읽고 고쳐 확정하는 곳. 확정하면 잠기고 학부모용 링크가 열린다 */
export function DiagnosisEditor({
  id,
  initial,
  confirmed,
  shareToken,
}: {
  id: string;
  initial: DiagnosisReport | null;
  confirmed: boolean;
  shareToken: string | null;
}) {
  const router = useRouter();
  const [report, setReport] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [askRegenerate, setAskRegenerate] = useState(false);
  const [pending, start] = useTransition();

  const run = (job: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      const res = await job();
      if (!res.ok) return void toast.error(res.error);
      toast.success(done);
      setDirty(false);
      router.refresh();
    });

  function generate() {
    setAskRegenerate(false);
    start(async () => {
      const res = await generateDiagnosis(id);
      if (!res.ok) return void toast.error(res.error);
      toast.success("초안을 만들었어요");
      // 새 초안은 서버에서 다시 읽어 온다 (key 가 바뀌어 이 편집기가 새로 그려진다)
      router.refresh();
    });
  }

  if (!report) {
    return (
      <EmptyState
        compact
        icon={Sparkles}
        title="초안이 아직 없어요"
        description={"학생이 방금 제출했다면 1분쯤 뒤에 새로 고쳐 보세요.\n바로 만들려면 아래 버튼을 누르세요."}
        action={
          <Button onClick={generate} disabled={pending}>
            {pending ? <RefreshCw className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
            {pending ? "만드는 중…" : "초안 만들기"}
          </Button>
        }
      />
    );
  }

  const edit = (patch: Partial<DiagnosisReport>) => {
    setReport({ ...report, ...patch });
    setDirty(true);
  };
  const editTarget = (index: number, patch: Partial<DiagnosisReport["targets"][number]>) =>
    edit({ targets: report.targets.map((t, i) => (i === index ? { ...t, ...patch } : t)) });

  return (
    <div className="flex flex-col gap-x5">
      {confirmed ? (
        <div className="flex flex-col gap-x3">
          <Notice tone="ok" title="확정한 진단서예요">
            학부모용 링크가 열려 있어요. 고치려면 확정을 풀어야 하고, 풀면 보낸 링크는 닫혀요.
          </Notice>
          <div className="flex flex-wrap items-center gap-x2">
            {shareToken && (
              <>
                <CopyLinkButton path={`/dx/r/${shareToken}`} label="학부모용 링크 복사" />
                <Button variant="outline" size="sm" asChild>
                  <a href={`/dx/r/${shareToken}`} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden />
                    열어서 인쇄
                  </a>
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => run(() => setDiagnosisConfirmed(id, false), "확정을 풀었어요. 보낸 링크는 닫혔어요")}
            >
              확정 풀고 고치기
            </Button>
          </div>
        </div>
      ) : (
        <Notice tone="warn" title="AI가 쓴 초안이에요">
          수치는 아래 근거 자료에 있는 것만 쓰게 했지만 틀릴 수 있어요. 근거 자료와 맞는지 읽어 보고 확정하세요.
        </Notice>
      )}

      {report.targets.map((t, i) => (
        <div key={i} className="flex flex-col gap-x3 rounded-r3 border border-stroke-neutral-muted p-x4">
          <p className="t4-bold text-fg-neutral">
            {TARGET_LABELS[i]} · {t.university} {t.department}
            {t.track && <span className="ml-x1 t4-regular text-fg-neutral-subtle">({t.track})</span>}
          </p>
          <div className="grid gap-x3 md:grid-cols-[10rem_1fr]">
            <FormField label="판단" htmlFor={`dx-level-${i}`}>
              <Select value={t.level} onValueChange={(v) => editTarget(i, { level: v as Level })} disabled={confirmed}>
                <SelectTrigger id={`dx-level-${i}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEVELS.map((level) => (
                    <SelectItem key={level} value={level}>
                      {level}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="근거" htmlFor={`dx-basis-${i}`}>
              <Textarea
                id={`dx-basis-${i}`}
                value={t.basis}
                onChange={(e) => editTarget(i, { basis: e.target.value })}
                rows={3}
                maxLength={2000}
                autoComplete="off"
                className="max-md:t5-regular"
                disabled={confirmed}
              />
            </FormField>
          </div>
        </div>
      ))}

      {FIELDS.map((f) => (
        <FormField key={f.key} label={f.label} htmlFor={`dx-${f.key}`} hint={f.hint}>
          <Textarea
            id={`dx-${f.key}`}
            value={report[f.key]}
            onChange={(e) => edit({ [f.key]: e.target.value })}
            rows={5}
            maxLength={3000}
            autoComplete="off"
            className="max-md:t5-regular"
            disabled={confirmed}
          />
        </FormField>
      ))}

      {!confirmed && (
        <FormActions>
          <Button variant="ghost" disabled={pending} onClick={() => setAskRegenerate(true)}>
            <RefreshCw aria-hidden />
            초안 다시 만들기
          </Button>
          <Button
            variant="outline"
            disabled={pending || !dirty}
            onClick={() => run(() => saveDiagnosisReport(id, report), "저장했어요")}
          >
            저장
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              run(async () => {
                const saved = await saveDiagnosisReport(id, report);
                return saved.ok ? setDiagnosisConfirmed(id, true) : saved;
              }, "확정했어요. 학부모용 링크가 열렸어요")
            }
          >
            {pending ? "처리 중…" : "저장하고 확정"}
          </Button>
        </FormActions>
      )}

      <ConfirmDialog
        open={askRegenerate}
        onOpenChange={setAskRegenerate}
        title="초안을 다시 만들까요?"
        description="지금 자료로 새로 쓰고, 고쳐 둔 내용은 지워져요."
        confirmLabel="다시 만들기"
        pending={pending}
        onConfirm={generate}
      />
    </div>
  );
}
