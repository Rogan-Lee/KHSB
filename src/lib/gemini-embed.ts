// 지식 문서 검색용 임베딩 (Google Gemini) — 서버 전용. 키가 없으면 null 을 돌려주고 낱말 검색만 쓴다.
// 문서 본문은 개인정보가 아니다. 문의 글을 보낼 때는 호출 측이 이름·연락처를 가린 뒤 넘긴다.

export const EMBED_PROVIDER = "Google";
// 글 전용 모델. 검색용 taskType 을 지원한다. 바꾸면 저장된 벡터와 맞지 않으니 문서를 다시 저장해야 한다.
export const EMBED_MODEL = "gemini-embedding-001";
const DIMS = 768;
const BATCH = 50;
const TIMEOUT_MS = 8000;

type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

/** 길이 1 로 맞춘 벡터를 글 순서대로 돌려준다. 키가 없으면 null, 호출이 실패하면 던진다 */
export async function embedTexts(texts: string[], taskType: TaskType): Promise<Float32Array[] | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const out: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:batchEmbedContents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        requests: texts.slice(i, i + BATCH).map((text) => ({
          model: `models/${EMBED_MODEL}`,
          content: { parts: [{ text }] },
          taskType,
          outputDimensionality: DIMS,
        })),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`embedding ${res.status}`);
    const json = (await res.json()) as { embeddings?: { values?: number[] }[] };
    for (const e of json.embeddings ?? []) out.push(normalize(e.values ?? []));
  }
  if (out.length !== texts.length) throw new Error("embedding count mismatch");
  return out;
}

// 3072 차원이 아니면 길이를 직접 맞춰야 한다 (Gemini 문서)
function normalize(values: number[]) {
  const v = Float32Array.from(values);
  let sum = 0;
  for (const x of v) sum += x * x;
  const len = Math.sqrt(sum) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= len;
  return v;
}
