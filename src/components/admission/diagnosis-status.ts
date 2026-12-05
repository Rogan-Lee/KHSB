import type { Tone } from "@/components/backoffice/ui";

type Stamps = { submittedAt: Date | null; hasReport: boolean; confirmedAt: Date | null };

/** 진단서 진행 상태 — 목록·상세·면담 화면이 같이 쓴다 */
export function diagnosisStatus(d: Stamps): { label: string; tone: Tone; hint: string } {
  if (d.confirmedAt) return { label: "확정", tone: "ok", hint: "학부모가 보는 링크가 열려 있어요" };
  if (d.hasReport) return { label: "검토 대기", tone: "warn", hint: "초안이 만들어졌어요. 읽고 고친 뒤 확정하세요" };
  if (d.submittedAt) return { label: "입력 완료", tone: "info", hint: "학생이 입력을 마쳤어요. 초안은 1분쯤 뒤에 만들어져요" };
  return { label: "입력 대기", tone: "gray", hint: "입력 링크를 학생이나 학부모께 보내세요" };
}
