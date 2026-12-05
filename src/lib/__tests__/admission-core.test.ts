import { describe, expect, it } from "vitest";
import { buildDiagnosisMessages } from "@/lib/admission/prompt";
import {
  buildEvidence,
  departmentMatches,
  emptyAnswers,
  excerptDoc,
  fillDown,
  guessColumns,
  normalizeAnswers,
  parseReport,
  parseTable,
  univKey,
  type MaterialMeta,
  type RowRecord,
} from "@/lib/admission/core";

describe("표 읽기", () => {
  it("엑셀 복사본(탭)과 따옴표 안 줄바꿈을 읽는다", () => {
    const rows = parseTable('대학\t모집단위\t70%컷\r\n서울대\t"경영\n대학"\t1.5\r\n\t경제학부\t1.4\r\n\r\n');
    expect(rows).toEqual([
      ["대학", "모집단위", "70%컷"],
      ["서울대", "경영 대학", "1.5"],
      ["", "경제학부", "1.4"],
    ]);
  });

  it("CSV 도 읽고 열을 짐작한다", () => {
    const [headers] = parseTable('대학명,전형명,모집단위,50% 컷,70% 컷\n"고려대","학교추천","경영, 경제",1.3,1.5');
    // 50% 컷과 70% 컷이 같이 있으면 70% 컷을 등급 기준으로 짐작한다
    expect(guessColumns(headers)).toEqual({ university: 0, track: 1, department: 2, gradeCut: 4 });
    expect(guessColumns(["대학", "학과", "합격자 평균 등급"]).gradeCut).toBe(2);
  });

  it("합쳐진 칸(대학 이름)을 윗줄 값으로 채운다", () => {
    const map = { university: 0, department: 1, track: null, gradeCut: 2 };
    expect(fillDown([["서울대", "경영", "1.5"], ["", "경제", "1.4"]], map)[1][0]).toBe("서울대");
  });
});

describe("이름 맞추기", () => {
  it("대학 이름 표기가 달라도 같은 키가 된다", () => {
    expect(univKey("서울대학교")).toBe(univKey(" 서울 대 "));
    expect(univKey("한국외대")).toBe(univKey("한국외국어대학교"));
    expect(univKey("연세대(미래)")).toBe("연세대");
  });

  it("학과·학부 표기 차이는 넘기고 한 글자 학과는 정확히만 맞춘다", () => {
    expect(departmentMatches("경영학부", "경영학과")).toBe(true);
    expect(departmentMatches("컴퓨터공학부(AI)", "컴퓨터공학")).toBe(true);
    expect(departmentMatches("법학과", "방법론학과")).toBe(false);
    expect(departmentMatches("화학과", "경영학과")).toBe(false);
  });
});

const material: MaterialMeta = {
  id: "m1",
  title: "2026 수시 입결",
  year: 2026,
  columns: { headers: ["대학", "전형", "모집단위", "70%컷"], map: { university: 0, track: 1, department: 2, gradeCut: 3 } },
};
const row = (univ: string, track: string, dept: string, cutValue: string): RowRecord => ({
  materialId: "m1",
  univKey: univKey(univ),
  track,
  department: dept,
  cells: [univ, track, dept, cutValue],
});
const rows = [
  row("서울대학교", "학생부종합(일반)", "경영대학", "1.4"),
  row("서울대학교", "학생부종합(일반)", "경제학부", "1.5"),
  row("서울대학교", "정시 나군", "경영대학", "-"),
  row("고려대학교", "학교추천", "경영대학", "2.6"),
];

function answers() {
  const a = emptyAnswers();
  a.targets[0] = { university: "서울대", department: "경영학과", track: "학종" };
  a.targets[1] = { university: "고려대", department: "심리학부", track: "교과" };
  a.targets[2] = { university: "없는대", department: "경영", track: "학종" };
  a.internal["1-1"] = "2.0";
  a.internal["1-2"] = "1.8";
  return a;
}

describe("근거 자료 고르기", () => {
  it("지망 대학·전형·학과에 맞는 줄만 고르고 내신 평균과의 차이를 계산한다", () => {
    const ev = buildEvidence(answers(), [material], rows, []);
    expect(ev.internalAvg).toBe(1.9);
    expect(ev.targets[0].exactDepartment).toBe(true);
    expect(ev.targets[0].tables[0].rows).toEqual([{ cells: rows[0].cells, gap: 0.5 }]);
    // 학과가 없으면 같은 대학·전형의 다른 줄을 넣고 표시한다
    expect(ev.targets[1].exactDepartment).toBe(false);
    expect(ev.targets[1].tables[0].rows[0].gap).toBe(-0.7);
    // 자료에 없는 대학
    expect(ev.targets[2].tables).toEqual([]);
  });

  it("글 자료는 대학 이름 앞뒤만, '항상 참고'는 통째로 넣는다", () => {
    const body = `${"가".repeat(500)}서울대 경영은 면접 비중이 크다.${"나".repeat(900)}`;
    const ev = buildEvidence(answers(), [], [], [
      { id: "d1", title: "전형 분석", body, alwaysUse: false },
      { id: "d2", title: "판단 기준", body: "0.3등급 이상 앞서면 안정", alwaysUse: true },
      { id: "d3", title: "무관", body: "다른 이야기", alwaysUse: false },
    ]);
    expect(ev.docs.map((d) => d.materialId)).toEqual(["d1", "d2"]);
    expect(ev.docs[0].excerpt).toContain("면접 비중");
    expect(ev.docs[0].excerpt.length).toBeLessThan(body.length);
    expect(excerptDoc("서울대", ["가"])).toBe("");
  });
});

describe("AI 지시문과 결과", () => {
  const ev = buildEvidence(answers(), [material], rows, []);

  it("자료에 있는 수치와 계산된 차이만 넣고, 없는 대학은 없다고 적는다", () => {
    const user = buildDiagnosisMessages({ grade: "고2", answers: answers(), evidence: ev })[1].content;
    expect(user).toContain("70%컷 | 학생 내신 평균과의 차이(70%컷 기준)");
    expect(user).toContain("서울대학교 | 학생부종합(일반) | 경영대학 | 1.4 | 0.5등급 모자람");
    expect(user).toContain("[지망 3] 없는대 경영 (학종)\n[자료] 보유 자료에 없음");
  });

  it("자료가 없는 지망은 AI 가 판단을 적어도 '자료 없음'으로 둔다", () => {
    const raw = JSON.stringify({
      summary: "종합",
      targets: [{ level: "소신", basis: "0.5등급 모자람" }, { level: "이상한 값", basis: "b" }, { level: "안정", basis: "지어낸 근거" }],
      questions: ["하나", "둘"],
    });
    const report = parseReport(`\`\`\`json\n${raw}\n\`\`\``, ev);
    expect(report.targets.map((t) => t.level)).toEqual(["소신", "자료 없음", "자료 없음"]);
    expect(report.targets[2].basis).toBe("보유 자료에 없음");
    expect(report.targets[0].university).toBe("서울대");
    expect(report.questions).toBe("하나\n둘");
    expect(parseReport("JSON 아님", ev).targets).toHaveLength(3);
  });
});

describe("공개 폼 입력 정리", () => {
  it("모양이 틀린 값·범위 밖 등급·긴 글을 걸러 낸다", () => {
    const a = normalizeAnswers({
      targets: [{ university: " 서울대 ", track: "수시" }, "문자열"],
      internal: { "1-1": "2.35등급", "1-2": "12", "9-9": "1" },
      mock: { 국어: 3, 수학: "abc" },
      activities: "가".repeat(5000),
    });
    expect(a.targets).toHaveLength(3);
    expect(a.targets[0]).toEqual({ university: "서울대", department: "", track: "" });
    // 1·3지망만 적으면 3지망이 2지망 자리로 온다
    const gap = normalizeAnswers({ targets: [{ university: "가대" }, {}, { university: "나대", track: "정시" }] });
    expect(gap.targets.map((t) => t.university)).toEqual(["가대", "나대", ""]);
    expect(a.internal).toEqual({ "1-1": "2.35", "1-2": "", "2-1": "", "2-2": "", "3-1": "" });
    expect(a.mock["국어"]).toBe("3");
    expect(a.mock["수학"]).toBe("");
    expect(a.activities).toHaveLength(2000);
  });
});
