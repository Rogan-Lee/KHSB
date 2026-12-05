// 입시 진단서 초안을 쓰는 AI 지시문. 서버(run.ts)에서만 쓴다 — 클라이언트 컴포넌트에서 import 하지 않는다.
import {
  MOCK_SUBJECTS,
  SEMESTERS,
  gapLabel,
  type Evidence,
  type EvidenceTable,
  type IntakeAnswers,
} from "@/lib/admission/core";

const SYSTEM_PROMPT = `너는 관리형 독서실 '강한선배' 원장(입시 컨설턴트)의 상담 준비를 돕는다.
상담 전에 학생이 적어 낸 정보와 원장이 모아 둔 입시 자료를 견주어 진단서 초안을 쓴다. 원장이 읽고 고친 뒤 학부모에게 전달한다.

지켜야 할 것:
- 합격선·등급·경쟁률 같은 수치는 아래 [자료]에 적힌 것만 쓴다. 자료에 없는 수치를 기억이나 짐작으로 쓰지 않는다.
- 지망 대학에 맞는 자료가 없으면 그 지망의 level 은 "자료 없음"으로 하고 basis 에 "보유 자료에 없음"이라고 쓴다.
- "학생 내신 평균과의 차이"는 이미 계산된 값이다. 다시 계산하지 말고 그대로 인용한다.
- [원장 자료 발췌]에 판단 기준이 있으면 그 기준대로 level 을 고른다. 기준이 없으면 차이가 작을수록 적정, 학생이 뚜렷이 앞서면 안정, 모자라면 소신, 크게 모자라면 상향으로 고르고 basis 에 근거 수치를 적는다.
- 학과가 일치하는 자료가 없어 같은 대학의 다른 학과 자료를 쓴 경우 basis 에 그 사실을 적는다.
- 합격을 장담하거나 단정하지 않는다. 학생을 깎아내리지 않는다.
- 안정·적정·소신·상향은 지망의 판단을 가리킬 때만 쓴다 ("소신 전형" 같은 말은 쓰지 않는다).
- 조언은 고등학생이 학교생활기록부에 남길 수 있는 범위에서 한다. 인턴십·논문·포트폴리오·자기소개서 같은 것은 권하지 않는다.
- 쉬운 한국어 존댓말(합니다체)로 쓴다. 마크다운·이모지·줄표를 쓰지 않는다.

아래 JSON 하나만 출력한다:
{
  "summary": "종합 의견 3~5문장",
  "targets": [{ "level": "안정|적정|소신|상향|자료 없음", "basis": "근거 2~3문장" }],
  "strategy": "전형 전략 3~5문장 (어느 전형이 유리한지, 지망 조합을 어떻게 볼지)",
  "activities": "교과 활동 진단과 보완할 점 3~5문장 (희망 학과와의 연결을 중심으로)",
  "questions": "상담 때 원장이 학생에게 확인할 것 3~5가지를 줄바꿈으로 구분"
}
targets 는 [지망] 순서대로 같은 개수만큼 쓴다.`;

function tableText(t: EvidenceTable): string {
  // 어느 열과 견준 값인지 적어 준다 — AI 가 다른 열(50% 컷 등)로 다시 계산하지 않게
  const head = [...t.headers, ...(t.gradeCut != null ? [`학생 내신 평균과의 차이(${t.headers[t.gradeCut]} 기준)`] : [])].join(" | ");
  const lines = t.rows.map((r) => [...r.cells, ...(t.gradeCut != null ? [gapLabel(r.gap) || "견줄 수 없음"] : [])].join(" | "));
  return `자료: ${t.title}${t.year ? ` (${t.year}학년도)` : ""}\n${head}\n${lines.join("\n")}`;
}

/** 이름·연락처는 넣지 않는다 — 진단에 필요 없다 */
export function buildDiagnosisMessages(input: { grade: string | null; answers: IntakeAnswers; evidence: Evidence }) {
  const { grade, answers, evidence } = input;
  const internal = SEMESTERS.filter((s) => answers.internal[s]).map((s) => `${s} ${answers.internal[s]}`).join(", ");
  const mock = MOCK_SUBJECTS.filter((s) => answers.mock[s]).map((s) => `${s} ${answers.mock[s]}`).join(", ");
  const student = [
    `학년: ${grade || "모름"}`,
    answers.school && `학교: ${answers.school}`,
    `내신 평균 등급(학기별): ${internal || "적지 않음"}${evidence.internalAvg != null ? ` → 전체 평균 ${evidence.internalAvg}` : ""}`,
    `모의고사 등급${answers.mockLabel ? `(${answers.mockLabel})` : ""}: ${mock || "적지 않음"}`,
    `희망 진로: ${answers.career || "적지 않음"}`,
    `교과 활동: ${answers.activities || "적지 않음"}`,
    `상담에서 묻고 싶은 것: ${answers.concerns || "적지 않음"}`,
  ].filter(Boolean).join("\n");

  const targets = evidence.targets.map((t, i) => {
    const title = `[지망 ${i + 1}] ${t.target.university} ${t.target.department || "학과 미정"} (${t.target.track || "전형 미정"})`;
    if (!t.tables.length) return `${title}\n[자료] 보유 자료에 없음`;
    const note = t.exactDepartment ? "" : "\n(학과가 일치하는 줄이 없어 같은 대학의 다른 줄을 넣었다)";
    return `${title}${note}\n[자료]\n${t.tables.map(tableText).join("\n\n")}`;
  });

  const docs = evidence.docs.map((d) => `«${d.title}»\n${d.excerpt}`).join("\n\n");
  const user = `[학생]\n${student}\n\n${targets.join("\n\n")}\n\n[원장 자료 발췌]\n${docs || "없음"}`;
  return [
    { role: "system" as const, content: SYSTEM_PROMPT },
    { role: "user" as const, content: user },
  ];
}
