import { describe, expect, it } from "vitest";
import {
  attachVectors,
  chunkDocs,
  decodeVector,
  encodeVector,
  parseKnowledgeDoc,
  renderKnowledge,
  searchKnowledge,
  type KnowledgeDoc,
} from "@/lib/inquiry-knowledge";

const filler = (topic: string) => Array.from({ length: 6 }, (_, i) => `${topic} 관련 안내 ${i + 1}번 항목입니다. 자세한 내용은 운영진에게 물어봐 주세요.`).join("\n\n");
const DOCS: KnowledgeDoc[] = [
  { id: "hours", title: "운영 시간", body: `평일 08:00~24:00, 주말 09:00~22:00\n공휴일은 주말과 같아요.\n\n${filler("교시표")}` },
  { id: "lunch", title: "도시락", body: `매주 목요일까지 앱에서 다음 주 도시락을 신청해요.\n\n${filler("식사")}` },
  { id: "rules", title: "이용 규정", body: `휴대폰은 입실할 때 보관함에 맡겨요.\n\n${filler("상벌점")}\n\n${filler("외출")}` },
  { id: "park", title: "오시는 길", body: `건물 주차장은 1시간 무료예요.\n\n${filler("교통")}` },
];

describe("inquiry knowledge", () => {
  it("문서를 문단 단위로 200자 안팎 조각으로 나눈다", () => {
    const chunks = chunkDocs(DOCS);
    expect(chunks.length).toBeGreaterThan(DOCS.length);
    expect(chunks.every((c) => c.text.length <= 200)).toBe(true);
    // 문단이 없는 긴 글도 끊는다
    const long = chunkDocs([{ id: "x", title: "긴 글", body: "가".repeat(500) }]);
    expect(long.map((c) => c.text.length)).toEqual([200, 200, 100]);
    expect(chunkDocs([{ id: "e", title: "빈 문서", body: " \n\n " }])).toEqual([]);
  });

  it("문의와 낱말이 겹치는 조각을 고르고, 제목이 맞으면 더 높게 본다", () => {
    const chunks = chunkDocs(DOCS);
    const lunch = searchKnowledge(chunks, "학부모: 도시락은 언제까지 신청하나요?", { budget: 600 });
    expect(lunch[0]).toMatchObject({ docId: "lunch" });
    expect(lunch[0].text).toContain("목요일");
    const parking = searchKnowledge(chunks, "주차 되나요?", { budget: 600 });
    expect(parking.map((c) => c.docId)).toContain("park");
    expect(searchKnowledge(chunks, "주말에는 몇 시까지 하나요?", { budget: 600 })[0].text).toContain("22:00");
  });

  it("전체가 예산 안에 들어가면 다 넘기고, 겹치는 조각이 없으면 아무것도 넘기지 않는다", () => {
    const small = chunkDocs(DOCS.slice(0, 1).map((d) => ({ ...d, body: "평일 08:00~24:00" })));
    expect(searchKnowledge(small, "차 가져가도 되나요")).toEqual(small);
    expect(searchKnowledge(chunkDocs(DOCS), "zzzz qqqq", { budget: 600 })).toEqual([]);
    // 예산을 넘겨 담지 않는다
    const picked = searchKnowledge(chunkDocs(DOCS), "안내 항목 운영진", { budget: 900 });
    expect(picked.reduce((n, c) => n + c.title.length + c.text.length + 8, 0)).toBeLessThanOrEqual(900);
  });

  it("낱말이 안 겹쳐도 뜻이 가까운 조각을 찾고, 두 순위를 합친다", () => {
    const chunks = chunkDocs(DOCS);
    // 조각마다 서로 수직인 벡터를 붙이고, 문의 벡터는 주차 조각 쪽으로 기울인다
    const unit = (i: number) => { const v = new Float32Array(chunks.length); v[i] = 1; return v; };
    const park = chunks.findIndex((c) => c.docId === "park");
    const withVectors = attachVectors(chunks, { model: "test", vectors: chunks.map((_, i) => encodeVector(unit(i))) });
    const query = "차 가져가도 되나요";
    expect(searchKnowledge(chunks, query, { budget: 600 }).some((c) => c.docId === "park" && c.text.includes("주차장"))).toBe(false);
    const found = searchKnowledge(withVectors, query, { budget: 600, queryVector: unit(park) });
    expect(found.some((c) => c.docId === "park" && c.text.includes("주차장"))).toBe(true);
    // 벡터 수가 조각 수와 다르면 붙이지 않는다 (본문이 바뀐 뒤의 옛 색인)
    expect(attachVectors(chunks, { model: "test", vectors: [] })[0].vector).toBeUndefined();
    // 값마다 1바이트로 줄여 저장한다 — 오차는 1/127 안쪽
    const back = decodeVector(encodeVector(new Float32Array([0.5, -1, 0.123])));
    expect([...back].map((x) => Number(x.toFixed(2)))).toEqual([0.5, -1, 0.13]);
  });

  it("편집기가 붙인 역슬래시·HTML 표기는 AI 에 넘기기 전에 걷어 낸다", () => {
    const body = "평일 08:00\\~24:00\n\n\\[주차\\] 1시간 무료 &gt; 이후 **유료**\n\n2026\\. 3. 2. 개강";
    expect(chunkDocs([{ id: "a", title: "안내", body }])[0].text).toBe("평일 08:00~24:00\n[주차] 1시간 무료 > 이후 유료\n2026. 3. 2. 개강");
  });

  it("AI 에 넘길 글은 문서 제목 아래로 모은다", () => {
    const text = renderKnowledge([
      { docId: "a", title: "운영 시간", text: "평일 08:00~24:00" },
      { docId: "b", title: "도시락", text: "목요일까지 신청" },
      { docId: "a", title: "운영 시간", text: "공휴일은 주말과 같아요." },
    ]);
    expect(text).toBe("## 운영 시간\n평일 08:00~24:00\n공휴일은 주말과 같아요.\n\n## 도시락\n목요일까지 신청");
  });

  it("저장된 문서가 깨져 있으면 건너뛴다", () => {
    expect(parseKnowledgeDoc("a", JSON.stringify({ title: "제목", body: "내용" }))).toMatchObject({ id: "a", title: "제목" });
    expect(parseKnowledgeDoc("a", "{")).toBeNull();
    expect(parseKnowledgeDoc("a", JSON.stringify({ title: 1 }))).toBeNull();
  });
});
