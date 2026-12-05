// 문의 답변의 지식 문서 — 원장님이 적어 두는 문서(제목 + 본문)를 조각내고, 문의마다 관련 조각만 골라 AI 에 넘긴다.
// 채널톡의 도큐먼트 → ALF 지식, CatchUp 의 "문서 청킹 → 검색 → 근거와 함께 초안" 흐름을 이 규모에 맞게 줄인 것.
// 여기는 순수 함수만 둔다 (클라이언트에서도 import).
//
// 검색은 두 가지를 합친다 (CatchUp 의 하이브리드 검색과 같은 생각):
//  · 낱말 — 글자 두 개씩(bigram) 겹치는 정도. "주차"·"도시락"처럼 같은 말을 쓴 질문을 잡는다.
//  · 뜻 — 임베딩 벡터의 가까움. "핸드폰 걷어요?" ↔ "휴대폰 제출"처럼 말이 다른 질문을 잡는다.
// 둘의 순위를 RRF 로 합친다. 임베딩이 없으면(키 없음·실패) 낱말만으로 고른다.
//
// ponytail: 벡터를 문서와 함께 저장해 서버 메모리에서 비교한다 — 문서 수십 개, 조각 수천 개까지는 충분하다.
// 그보다 커지면 pgvector 표 + 한국어 전문 검색 인덱스로 옮긴다.

export const KNOWLEDGE_DOC_PREFIX = "inquiry.doc.";
/** 예전 "시설 안내" 한 칸에 적어 둔 글 — 문서 목록에 문서 하나로 보인다 */
export const LEGACY_DOC_ID = "legacy";
export const LEGACY_DOC_TITLE = "시설 안내";
export const KNOWLEDGE_MAX_DOCS = 50;
export const KNOWLEDGE_TITLE_MAX_LEN = 60;
/** 문서 하나의 글자 수 — 파일로 올린 규정·안내문이 들어가야 해서 넉넉히 둔다 */
export const KNOWLEDGE_BODY_MAX_LEN = 20000;

// 2026-12-05 실측(강한선배 규정 문서 + 말을 바꾼 질문 12개): 조각이 작을수록 뜻 검색이 정확했다
// (예산이 빠듯할 때 500자 7/12 → 180자 10/12). 낱말만으로는 4~8/12, 뜻을 합치면 예산 2,600자에서 12/12.
const CHUNK_MAX = 200;
/** AI 에 넘기는 참고 문서 분량(글자). Groq 무료 등급이 분당 8,000토큰이라 한 번에 약 1,500토큰만 쓴다 */
export const KNOWLEDGE_BUDGET = 2600;

export type KnowledgeDoc = { id: string; title: string; body: string; updatedAt?: string | null };
export type KnowledgeChunk = {
  docId: string;
  title: string;
  text: string;
  /** 길이 1 로 맞춘 임베딩 벡터 (없으면 낱말 검색만) */
  vector?: Float32Array;
};

/** 문서와 함께 저장하는 임베딩 — 조각 순서대로, 값마다 1바이트로 줄여 base64 로 */
export type StoredEmbedding = { model: string; vectors: string[] };

// 길이 1 인 벡터의 값(-1~1)을 -127~127 정수로 줄인다 — 조각 하나가 3KB → 1KB.
// 서버가 새로 뜰 때마다 문서를 통째로 읽으므로 작게 둔다 (순위는 거의 그대로다).
export const encodeVector = (v: Float32Array) =>
  Buffer.from(Int8Array.from(v, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 127)).buffer).toString("base64");
export function decodeVector(b64: string): Float32Array {
  const buf = Buffer.from(b64, "base64");
  return Float32Array.from(new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength), (x) => x / 127);
}

/** 저장된 벡터를 조각에 붙인다. 조각 수가 다르면(본문이나 자르는 방식이 바뀜) 붙이지 않는다 */
export function attachVectors(chunks: KnowledgeChunk[], emb: StoredEmbedding | null | undefined): KnowledgeChunk[] {
  if (!emb || emb.vectors.length !== chunks.length) return chunks;
  return chunks.map((c, i) => ({ ...c, vector: decodeVector(emb.vectors[i]) }));
}

export function parseKnowledgeDoc(
  id: string,
  value: string,
  updatedAt?: Date | null,
): (KnowledgeDoc & { emb: StoredEmbedding | null }) | null {
  try {
    const o = JSON.parse(value);
    if (typeof o?.title !== "string" || typeof o?.body !== "string") return null;
    const emb =
      typeof o.emb?.model === "string" && Array.isArray(o.emb.vectors) && o.emb.vectors.every((v: unknown) => typeof v === "string")
        ? (o.emb as StoredEmbedding)
        : null;
    return { id, title: o.title, body: o.body, updatedAt: updatedAt?.toISOString() ?? null, emb };
  } catch {
    return null;
  }
}

/**
 * 편집기(Tiptap)가 저장한 마크다운을 AI 가 읽을 글로 되돌린다 — "08:00\\~24:00", "\\[주차\\]", "&gt;" 처럼
 * 붙은 역슬래시·HTML 표기와 굵게 표시를 걷어 낸다. 근거 문장 대조도 이 글로 한다.
 */
export function plainKnowledgeText(markdown: string) {
  return markdown
    .replace(/\\([^\w\s])/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/(\*\*|__)(.+?)\1/g, "$2");
}

/** 문단 단위로 자르고, 짧은 문단은 이어 붙여 한 조각을 CHUNK_MAX 글자 안팎으로 맞춘다 */
export function chunkDocs(docs: KnowledgeDoc[], max = CHUNK_MAX): KnowledgeChunk[] {
  const chunks: KnowledgeChunk[] = [];
  for (const doc of docs) {
    const paragraphs = plainKnowledgeText(doc.body)
      .split(/\n\s*\n/)
      // 한 문단이 너무 길면 줄 단위로, 그래도 길면 글자 수로 끊는다
      .flatMap((p) => (p.length > max ? p.split("\n") : [p]))
      .flatMap((p) => (p.length > max ? (p.match(new RegExp(`[\\s\\S]{1,${max}}`, "g")) ?? []) : [p]))
      .map((p) => p.trim())
      .filter(Boolean);
    let text = "";
    for (const p of paragraphs) {
      if (text && text.length + p.length + 1 > max) {
        chunks.push({ docId: doc.id, title: doc.title, text });
        text = "";
      }
      text = text ? `${text}\n${p}` : p;
    }
    if (text) chunks.push({ docId: doc.id, title: doc.title, text });
  }
  return chunks;
}

const bigrams = (s: string) => {
  const t = s.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
};

const RRF_K = 60;
/** 뜻 검색에서 후보로 올리는 조각 수 */
const VECTOR_TOP = 12;
/** RRF 에서 뜻 순위에 주는 비중 (낱말 순위는 1) */
const VECTOR_WEIGHT = 2;

/**
 * 문의와 관련 있는 조각을 고른다. 전체가 예산 안에 들어가면 고르지 않고 다 넘긴다.
 *  · 낱말 점수 = 문의와 겹치는 글자쌍마다 드문 글자쌍일수록 높게(IDF), 제목에 있으면 한 번 더.
 *  · 뜻 점수 = 문의 벡터(queryVector)와 조각 벡터의 내적 — 둘 다 있을 때만.
 *  · 두 순위를 RRF(1 / (60 + 순위))로 합쳐 높은 것부터 예산만큼 담는다.
 * 고른 게 없으면 빈 배열 — AI 는 근거 없이 답하지 못하고 운영진에게 넘긴다.
 */
export function searchKnowledge(
  chunks: KnowledgeChunk[],
  query: string,
  opts: { budget?: number; queryVector?: Float32Array | null; vectorWeight?: number } = {},
): KnowledgeChunk[] {
  const budget = opts.budget ?? KNOWLEDGE_BUDGET;
  const size = (c: KnowledgeChunk) => c.title.length + c.text.length + 8;
  if (chunks.reduce((n, c) => n + size(c), 0) <= budget) return chunks;

  const q = bigrams(query);
  const grams = chunks.map((c) => ({ text: bigrams(c.text), title: bigrams(c.title) }));
  const df = new Map<string, number>();
  for (const g of grams) for (const b of new Set([...g.text, ...g.title])) df.set(b, (df.get(b) ?? 0) + 1);
  const lexical = chunks
    .map((_, i) => {
      let score = 0;
      for (const b of q) {
        const idf = Math.log(1 + chunks.length / (df.get(b) ?? chunks.length));
        if (grams[i].text.has(b)) score += idf;
        if (grams[i].title.has(b)) score += idf;
      }
      return { i, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i);

  const qv = opts.queryVector;
  const semantic = !qv
    ? []
    : chunks
        .flatMap((c, i) => (c.vector && c.vector.length === qv.length ? [{ i, score: dot(c.vector, qv) }] : []))
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, VECTOR_TOP);

  const fused = new Map<number, number>();
  const weights = [1, opts.vectorWeight ?? VECTOR_WEIGHT];
  [lexical, semantic].forEach((ranking, r) => {
    ranking.forEach((s, rank) => fused.set(s.i, (fused.get(s.i) ?? 0) + weights[r] / (RRF_K + rank + 1)));
  });
  const order = [...fused.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([i]) => i);

  const picked: number[] = [];
  let used = 0;
  for (const i of order) {
    if (used + size(chunks[i]) > budget) continue;
    picked.push(i);
    used += size(chunks[i]);
  }
  // 같은 문서의 조각은 원래 순서대로 읽히게 되돌린다
  return picked.sort((a, b) => a - b).map((i) => chunks[i]);
}

function dot(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** AI 에 넘기는 글 — 문서 제목 아래 조각을 모은다 */
export function renderKnowledge(chunks: KnowledgeChunk[]) {
  const byDoc = new Map<string, { title: string; texts: string[] }>();
  for (const c of chunks) {
    const doc = byDoc.get(c.docId) ?? { title: c.title, texts: [] };
    doc.texts.push(c.text);
    byDoc.set(c.docId, doc);
  }
  return [...byDoc.values()].map((d) => `## ${d.title}\n${d.texts.join("\n")}`).join("\n\n");
}
