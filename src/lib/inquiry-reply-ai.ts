// 문의 답변 AI 호출 — 서버 전용. 규칙·판정은 inquiry-reply.ts (순수 함수).
// "use server" 파일이 아니므로 여기 export 는 공개 엔드포인트가 아니다. 호출 측이 권한을 확인한다.

import { EMBED_MODEL, EMBED_PROVIDER, embedTexts } from "@/lib/gemini-embed";
import { groqChat, studentRoster } from "@/lib/groq";
import {
  attachVectors,
  chunkDocs,
  encodeVector,
  KNOWLEDGE_BUDGET,
  KNOWLEDGE_DOC_PREFIX,
  LEGACY_DOC_ID,
  LEGACY_DOC_TITLE,
  parseKnowledgeDoc,
  renderKnowledge,
  searchKnowledge,
  type KnowledgeChunk,
  type KnowledgeDoc,
  type StoredEmbedding,
} from "@/lib/inquiry-knowledge";
import {
  INQUIRY_AI_KEY,
  inquirySystemPrompt,
  parseInquiryAiSettings,
  parseInquiryDraft,
  squash,
  type InquiryAiSettings,
  type InquiryChannel,
  type InquiryDraft,
} from "@/lib/inquiry-reply";
import { createPseudonymizer, dropSensitiveSentences, type MaskTarget } from "@/lib/privacy/pseudonym";
import { prisma } from "@/lib/prisma";

const FEATURE: Record<InquiryChannel, string> = {
  FAMILY_CHAT: "문의 답변 (가족 톡방)",
  PARENT_INQUIRY: "문의 답변 (학부모 문의)",
  WAITLIST: "문의 답변 (입회 문의)",
};

export async function getInquiryAiSettings(): Promise<InquiryAiSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: INQUIRY_AI_KEY }, select: { value: true } });
  return parseInquiryAiSettings(row?.value);
}

// 문의마다 문서 본문·벡터를 다시 읽지 않게 서버 인스턴스에 들어 둔다 (Supabase egress 절감).
// 먼저 키와 수정 시각만 읽어 바뀐 게 없으면 들어 둔 것을 쓴다.
let docCache: { stamp: string; docs: KnowledgeDoc[]; chunks: KnowledgeChunk[] } | null = null;

async function loadKnowledge() {
  const where = { key: { startsWith: KNOWLEDGE_DOC_PREFIX } };
  const heads = await prisma.appSetting.findMany({ where, select: { key: true, updatedAt: true }, orderBy: { key: "asc" } });
  const stamp = heads.map((h) => `${h.key}@${h.updatedAt.getTime()}`).join("|");
  if (docCache?.stamp !== stamp) {
    const rows = await prisma.appSetting.findMany({ where, select: { key: true, value: true, updatedAt: true } });
    const parsed = rows.flatMap((r) => parseKnowledgeDoc(r.key.slice(KNOWLEDGE_DOC_PREFIX.length), r.value, r.updatedAt) ?? []);
    docCache = {
      stamp,
      // 화면으로 가는 목록에는 벡터를 싣지 않는다
      docs: parsed.map((d) => ({ id: d.id, title: d.title, body: d.body, updatedAt: d.updatedAt })),
      chunks: parsed.flatMap(({ emb, ...doc }) => attachVectors(chunkDocs([doc]), emb)),
    };
  }
  return docCache;
}

const legacyDoc = (s: InquiryAiSettings): KnowledgeDoc[] =>
  s.guide.trim() ? [{ id: LEGACY_DOC_ID, title: LEGACY_DOC_TITLE, body: s.guide, updatedAt: null }] : [];

/**
 * 지식 문서 — AppSetting 에 문서마다 한 줄("inquiry.doc.<id>")로 둔다. 제목 순.
 * 예전 "시설 안내" 한 칸에 적어 둔 글이 있으면 문서 하나로 함께 돌려준다.
 * ponytail: 문서 수십 개 규모라 전용 표 없이 둔다. 검색 인덱스가 필요해지면 표를 따로 만든다
 */
export async function getKnowledgeDocs(settings?: InquiryAiSettings): Promise<KnowledgeDoc[]> {
  const [cache, s] = await Promise.all([loadKnowledge(), settings ?? getInquiryAiSettings()]);
  return [...cache.docs, ...legacyDoc(s)].sort((x, y) => x.title.localeCompare(y.title, "ko"));
}

/** 검색할 조각 — 저장해 둔 임베딩 벡터가 붙어 있다 (예전 시설 안내 글에는 없다) */
async function getKnowledgeChunks(settings: InquiryAiSettings): Promise<KnowledgeChunk[]> {
  return [...(await loadKnowledge()).chunks, ...chunkDocs(legacyDoc(settings))];
}

/**
 * 문서를 저장할 때 조각마다 임베딩을 만든다 (뜻으로 찾는 검색용). 키가 없거나 실패하면 null —
 * 그 문서는 낱말 검색으로만 찾는다.
 */
export async function embedKnowledgeDoc(title: string, body: string): Promise<StoredEmbedding | null> {
  try {
    const chunks = chunkDocs([{ id: "", title, body }]);
    const vectors = await embedTexts(chunks.map((c) => `${title}\n${c.text}`), "RETRIEVAL_DOCUMENT");
    return vectors && { model: EMBED_MODEL, vectors: vectors.map(encodeVector) };
  } catch (error) {
    console.error("[knowledge embed]", error);
    return null;
  }
}

/** 문의 글의 벡터 — 이름·연락처·민감 문장을 가린 뒤 보낸다. 실패하면 null (낱말 검색만) */
async function embedQuery(text: string, input: { targets?: MaskTarget[]; studentId?: string | null; actorId?: string | null }) {
  if (!process.env.GEMINI_API_KEY) return null;
  const p = createPseudonymizer(input.targets ?? [], await studentRoster());
  const cleaned = dropSensitiveSentences(text);
  const masked = p.mask(cleaned.text);
  let ok = false;
  try {
    const [vector] = (await embedTexts([masked], "RETRIEVAL_QUERY")) ?? [];
    ok = !!vector;
    return vector ?? null;
  } catch (error) {
    console.error("[knowledge query embed]", error);
    return null;
  } finally {
    const c = p.counts();
    await prisma.aiTransferLog
      .create({
        data: {
          feature: "문의 검색",
          provider: EMBED_PROVIDER,
          model: EMBED_MODEL,
          studentId: input.studentId ?? null,
          actorId: input.actorId ?? null,
          maskedNames: c.names,
          maskedContacts: c.contacts,
          droppedSensitive: cleaned.dropped,
          inputChars: masked.length,
          outputChars: 0,
          ok,
        },
      })
      .catch((error) => console.error("[ai-transfer-log]", error));
  }
}

export type InquiryAnswer = InquiryDraft & {
  /** 답의 근거가 된 문서 제목 (auto 일 때) */
  sources: string[];
  /** AI 에 넘긴 문서 제목 — 문의와 관련 있다고 고른 것 */
  searched: string[];
};

type InquiryInput = {
  channel: InquiryChannel;
  question: string;
  /** 앞선 대화 (가족 톡방) */
  history?: string;
  /** 글에 나올 수 있는 당사자 이름 — 가명으로 바꿔 보낸다 */
  targets?: MaskTarget[];
  studentId?: string | null;
  /** 초안을 누른 직원. 자동 실행이면 비운다 */
  actorId?: string | null;
  settings?: InquiryAiSettings;
  /** 전송 기록에 남길 이름 (기본은 채널 이름) */
  feature?: string;
};

/**
 * 문의와 관련 있는 문서 조각을 골라 AI 에 묻는다. 답이 필요 없는 글이면 null, AI 가 실패하면 던진다.
 * 근거 검사는 AI 에 넘긴 조각만으로 한다 — 넘기지 않은 문서를 근거로 댈 수 없다.
 */
export async function askInquiryAi(input: InquiryInput, settings: InquiryAiSettings): Promise<InquiryAnswer | null> {
  const question = input.question.trim();
  const chunks = await getKnowledgeChunks(settings);
  // "그럼 주말은요?" 같은 이어지는 질문도 찾게 앞선 대화의 마지막 두 줄을 검색어에 보탠다
  const recent = (input.history ?? "").split("\n").slice(-2).join("\n");
  const query = `${question}\n${recent}`.trim();
  // 전체가 예산 안이면 통째로 넘기므로 문의를 임베딩하지 않는다
  const fits = chunks.reduce((n, c) => n + c.title.length + c.text.length + 8, 0) <= KNOWLEDGE_BUDGET;
  const queryVector = fits || !chunks.some((c) => c.vector) ? null : await embedQuery(query, input);
  const picked = searchKnowledge(chunks, query, { queryVector });
  const knowledge = renderKnowledge(picked);
  const raw = await groqChat({
    feature: input.feature ?? FEATURE[input.channel],
    targets: input.targets,
    studentId: input.studentId,
    actorId: input.actorId,
    messages: [
      { role: "system", content: inquirySystemPrompt(input.channel, knowledge) },
      {
        role: "user",
        content: `${input.history ? `[앞선 대화]\n${input.history}\n\n` : ""}[문의]\n${question}`,
      },
    ],
    options: { temperature: 0.2, response_format: { type: "json_object" } },
  });
  const draft = parseInquiryDraft(raw, question, knowledge);
  if (!draft) return null;
  const titles = (chunks: typeof picked) => [...new Set(chunks.map((c) => c.title))];
  return {
    ...draft,
    sources: draft.auto ? titles(picked.filter((c) => squash(c.text).includes(draft.evidence))) : [],
    searched: titles(picked),
  };
}

/**
 * 문의 하나에 답변을 쓴다. 꺼져 있거나, 답이 필요 없는 글이거나, AI 가 실패하면 null.
 * auto(그대로 보내도 됨)·handoff(운영진에게 넘김)는 먼저 응대를 켰을 때만 true 가 된다.
 */
export async function draftInquiryReply(input: InquiryInput): Promise<InquiryAnswer | null> {
  const settings = input.settings ?? (await getInquiryAiSettings());
  if (!settings.enabled || !input.question.trim() || !process.env.GROQ_API_KEY) return null;
  try {
    const answer = await askInquiryAi(input, settings);
    return answer && { ...answer, auto: answer.auto && settings.autoReply, handoff: answer.handoff && settings.autoReply };
  } catch (error) {
    console.error("[inquiry reply]", error);
    return null;
  }
}
