"use client";

// 상담 전 입력 폼 — 링크 하나에 한 번만 제출할 수 있다 (submitIntake).
// 제출 버튼은 하단에 고정하지 않고 폼 끝에 둔다. 키보드가 열려도 따로 처리할 것이 없다.

import { useState, useTransition, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { RadioGroupField } from "@seed-design/react";
import { submitIntake } from "@/actions/admission";
import { IconTile } from "@/components/portal/ui";
import { useStickyState } from "@/hooks/use-sticky-state";
import {
  cleanGrade,
  emptyAnswers,
  MOCK_SUBJECTS,
  SEMESTERS,
  TARGET_LABELS,
  TRACKS,
  type IntakeAnswers,
  type IntakeTarget,
  type Track,
} from "@/lib/admission/core";
import { ActionButton } from "seed-design/ui/action-button";
import { Callout } from "seed-design/ui/callout";
import { Checkbox } from "seed-design/ui/checkbox";
import { Chip } from "seed-design/ui/chip";
import { TextField, TextFieldInput, TextFieldTextarea } from "seed-design/ui/text-field";

const EMPTY = emptyAnswers();

// 한 줄 입력칸 공통 속성. 엔터는 다음 칸으로 간다 (focusNextOnEnter)
const LINE = { type: "text", inputMode: "text", autoComplete: "off", enterKeyHint: "next" } as const;
const AREA = { inputMode: "text", autoComplete: "off", enterKeyHint: "enter" } as const;
const TEXT_FIELDS = "input[type=text], textarea";

// 회색 블록(bg-layer-fill) 안의 입력칸은 흰 채움으로 띄운다 (SEED text-input 은 기본 투명)
const ON_FILL = "bg-bg-layer-default";

const CONSENT: [string, ReactNode][] = [
  ["목적", "입시 상담 준비와 진단서 작성"],
  ["항목", "이름, 학년, 학교, 희망 대학·학과·전형, 내신·모의고사 성적, 희망 진로, 교과 활동, 상담 요청 내용"],
  [
    "보유 기간",
    <strong key="keep" className="t4-bold underline underline-offset-2">
      상담이 끝난 날부터 1년
    </strong>,
  ],
  ["거부", "동의하지 않을 수 있어요. 다만 사전 입력을 제출할 수 없어요."],
];

const semesterLabel = (s: string) => `${s[0]}학년 ${s[2]}학기`;
/** 적었는데 등급(1~9)으로 읽히지 않는 값 — 서버가 빈 칸으로 지우기 전에 알려 준다 */
const badGrade = (v: string) => v !== "" && cleanGrade(v) === "";

function problemOf(answers: IntakeAnswers, consent: boolean): string {
  if (!answers.targets[0].university.trim()) return "1지망 대학을 입력해 주세요";
  if (SEMESTERS.some((s) => badGrade(answers.internal[s] ?? ""))) return "내신 등급은 1에서 9 사이 숫자로 입력해 주세요";
  if (!consent) return "개인정보 수집·이용에 동의해 주세요";
  return "";
}

/** 한 줄 입력칸에서 엔터를 누르면 다음 칸으로 간다 */
function focusNextOnEnter(e: KeyboardEvent<HTMLFormElement>) {
  const el = e.target;
  if (e.key !== "Enter" || e.nativeEvent.isComposing || !(el instanceof HTMLInputElement) || el.type !== "text") return;
  e.preventDefault();
  const fields = [...e.currentTarget.querySelectorAll<HTMLElement>(TEXT_FIELDS)];
  fields[fields.indexOf(el) + 1]?.focus();
}

/** 키보드가 올라와도 입력칸이 가려지지 않게 */
function keepInView(e: FocusEvent<HTMLFormElement>) {
  if (e.target.matches(TEXT_FIELDS)) e.target.scrollIntoView({ block: "nearest" });
}

export function IntakeForm({ token, name, grade }: { token: string; name: string; grade: string | null }) {
  // 실수로 새로 고쳐도 적던 내용이 남게 탭 저장소(sessionStorage)에 둔다. 동의 체크는 남기지 않는다
  const [answers, setAnswers] = useStickyState<IntakeAnswers>(`dx-draft:${token}`, EMPTY);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  const set = (patch: Partial<IntakeAnswers>) => setAnswers((a) => ({ ...a, ...patch }));
  const setTarget = (i: number, patch: Partial<IntakeTarget>) =>
    setAnswers((a) => ({ ...a, targets: a.targets.map((t, idx) => (idx === i ? { ...t, ...patch } : t)) }));

  function submit() {
    const problem = problemOf(answers, consent);
    setError(problem);
    if (problem) return;
    startTransition(async () => {
      // 연결이 끊기면 throw 로 온다
      const result = await submitIntake(token, { answers, consent }).catch(() => null);
      if (result?.ok) {
        setDone(true);
        setAnswers(EMPTY); // 저장해 둔 초안을 비운다
      } else {
        setError(result?.error ?? "제출하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요");
      }
    });
  }

  if (done) return <IntakeDone />;

  return (
    <form
      noValidate
      className="flex flex-col gap-x10"
      // 제출은 버튼으로만 한다. 한 번만 낼 수 있어서 엔터로 잘못 제출되지 않게 막는다
      onSubmit={(e) => e.preventDefault()}
      onKeyDown={focusNextOnEnter}
      onFocus={keepInView}
    >
      <div>
        {grade && <p className="t4-medium text-fg-neutral-subtle">{grade}</p>}
        <h1 className="t9-bold text-fg-neutral">{name} 학생 상담 전 입력</h1>
        <p className="mt-x2 t5-regular text-fg-neutral-muted">
          상담을 준비하는 데 쓰여요. 5분쯤 걸리고, 모르는 칸은 비워 두어도 돼요.
        </p>
      </div>

      <TextField
        size="large"
        label="학교"
        labelWeight="bold"
        value={answers.school}
        onValueChange={({ value }) => set({ school: value })}
      >
        <TextFieldInput {...LINE} maxLength={40} placeholder="예: ○○고등학교" />
      </TextField>

      <FormSection title="희망 대학" description="1지망 대학은 꼭 적어 주세요.">
        {answers.targets.map((t, i) => (
          <div
            key={i}
            role="group"
            aria-labelledby={`dx-target-${i}`}
            className="rounded-r4 bg-bg-layer-fill px-x4 pb-x5 pt-x4"
          >
            <h3 id={`dx-target-${i}`} className="mb-x4 t5-bold text-fg-neutral">
              {TARGET_LABELS[i]}
            </h3>
            <div className="flex flex-col gap-x5">
              <TextField
                size="large"
                label="대학"
                className={ON_FILL}
                value={t.university}
                onValueChange={({ value }) => setTarget(i, { university: value })}
                required={i === 0}
                showRequiredIndicator={i === 0}
                invalid={i === 0 && error !== "" && !t.university.trim()}
                errorMessage="1지망 대학을 입력해 주세요"
              >
                <TextFieldInput {...LINE} maxLength={40} placeholder="예: 서울대학교" />
              </TextField>
              <TextField
                size="large"
                label="학과"
                className={ON_FILL}
                value={t.department}
                onValueChange={({ value }) => setTarget(i, { department: value })}
              >
                <TextFieldInput {...LINE} maxLength={40} placeholder="예: 경영학과" />
              </TextField>
              <RadioGroupField.Root value={t.track} onValueChange={(v) => setTarget(i, { track: v as Track })}>
                <RadioGroupField.Header>
                  <RadioGroupField.Label>전형</RadioGroupField.Label>
                </RadioGroupField.Header>
                <div className="flex flex-wrap gap-x2">
                  {TRACKS.map((track) => (
                    <Chip.RadioItem key={track} value={track} variant="outlineStrong">
                      <Chip.Label>{track}</Chip.Label>
                    </Chip.RadioItem>
                  ))}
                </div>
              </RadioGroupField.Root>
            </div>
          </div>
        ))}
      </FormSection>

      <FormSection
        title="내신"
        description="학기마다 전 과목 평균 등급을 적어 주세요. 아직 없는 학기는 비워 두세요."
      >
        <div className="grid grid-cols-2 gap-x3">
          {SEMESTERS.map((s) => {
            const value = answers.internal[s] ?? "";
            return (
              <TextField
                key={s}
                size="large"
                label={semesterLabel(s)}
                value={value}
                onValueChange={({ value: v }) =>
                  setAnswers((a) => ({ ...a, internal: { ...a.internal, [s]: v.replace(/[^\d.]/g, "") } }))
                }
                invalid={badGrade(value)}
                errorMessage="1~9 사이로 적어 주세요"
              >
                <TextFieldInput {...LINE} inputMode="decimal" maxLength={4} placeholder="예: 2.3" />
              </TextField>
            );
          })}
        </div>
      </FormSection>

      <FormSection title="모의고사" description="가장 최근에 본 시험의 등급(1~9)을 적어 주세요.">
        <TextField
          size="large"
          label="시험"
          value={answers.mockLabel}
          onValueChange={({ value }) => set({ mockLabel: value })}
        >
          <TextFieldInput {...LINE} maxLength={30} placeholder="예: 9월 모의평가" />
        </TextField>
        <div className="grid grid-cols-3 gap-x3">
          {MOCK_SUBJECTS.map((s) => (
            <TextField
              key={s}
              size="large"
              label={s}
              value={answers.mock[s] ?? ""}
              // 한 자리(1~9)만 받는다. 새로 누른 숫자가 앞의 숫자를 바꾼다
              onValueChange={({ value: v }) =>
                setAnswers((a) => ({ ...a, mock: { ...a.mock, [s]: v.replace(/[^1-9]/g, "").slice(-1) } }))
              }
            >
              <TextFieldInput {...LINE} inputMode="numeric" maxLength={2} placeholder="등급" />
            </TextField>
          ))}
        </div>
      </FormSection>

      <TextField
        size="large"
        label="희망 진로"
        labelWeight="bold"
        value={answers.career}
        onValueChange={({ value }) => set({ career: value })}
      >
        <TextFieldInput {...LINE} maxLength={200} placeholder="예: 반도체 연구원" />
      </TextField>

      <TextField
        size="large"
        label="교과 활동"
        labelWeight="bold"
        description="세부능력 특기사항에 남을 만한 탐구·발표·보고서, 독서, 동아리 활동을 과목과 함께 적어 주세요."
        value={answers.activities}
        onValueChange={({ value }) => set({ activities: value })}
        maxGraphemeCount={2000}
      >
        <TextFieldTextarea {...AREA} maxLength={2000} placeholder="예: 생명과학 유전 단원 탐구 보고서" />
      </TextField>

      <TextField
        size="large"
        label="상담에서 묻고 싶은 것"
        labelWeight="bold"
        value={answers.concerns}
        onValueChange={({ value }) => set({ concerns: value })}
        maxGraphemeCount={1000}
      >
        <TextFieldTextarea {...AREA} maxLength={1000} placeholder="예: 수시와 정시 중 어디에 더 힘을 쏟을지" />
      </TextField>

      <FormSection title="개인정보 수집·이용 동의 (필수)">
        <dl className="flex flex-col gap-x3 rounded-r4 border border-stroke-neutral-muted p-x4">
          {CONSENT.map(([term, body]) => (
            <div key={term}>
              <dt className="t3-bold text-fg-neutral-subtle">{term}</dt>
              <dd className="mt-x0_5 t4-regular text-fg-neutral">{body}</dd>
            </div>
          ))}
        </dl>
        <Checkbox
          tone="brand"
          size="large"
          label="위 내용에 동의합니다"
          checked={consent}
          onCheckedChange={(checked) => setConsent(checked === true)}
        />
      </FormSection>

      <div className="flex flex-col gap-x3">
        {error && <Callout role="alert" tone="critical" description={error} />}
        <ActionButton
          type="button"
          size="large"
          className="w-full"
          loading={pending}
          disabled={pending}
          onClick={submit}
        >
          제출하기
        </ActionButton>
      </div>
    </form>
  );
}

/** 제출을 마친 화면 — 방금 제출했을 때와 이미 제출한 링크를 다시 열었을 때 같이 쓴다 */
export function IntakeDone() {
  return (
    <div role="status" className="flex flex-col items-center py-x16 text-center">
      <IconTile icon={CheckCircle2} tone="ok" size={64} round />
      <h1 className="mt-x6 t9-bold text-fg-neutral">제출을 마쳤어요</h1>
      <p className="mt-x2 t5-regular text-fg-neutral-muted">
        입력해 주신 내용을 바탕으로 상담을 준비할게요. 고칠 내용이 있으면 상담 때 말씀해 주세요.
      </p>
    </div>
  );
}

function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="t5-bold text-fg-neutral">{title}</h2>
      {description && <p className="mt-x1 t4-regular text-fg-neutral-subtle">{description}</p>}
      <div className="mt-x4 flex flex-col gap-x3">{children}</div>
    </section>
  );
}
