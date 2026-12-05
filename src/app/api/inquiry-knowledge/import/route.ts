import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { DOC_IMPORT_MAX_BYTES, DocImportError, extractDocument } from "@/lib/doc-import";
import { KNOWLEDGE_BODY_MAX_LEN } from "@/lib/inquiry-knowledge";

// 편집기가 저장할 때 글자를 조금 보탠다(빈 줄·표기) — 가져온 글이 곧바로 한도를 넘지 않게 여유를 둔다
const IMPORT_BODY_MAX_LEN = KNOWLEDGE_BODY_MAX_LEN - 2000;
import { isFullAccess } from "@/lib/roles";

export const runtime = "nodejs";

/**
 * 파일을 지식 문서 초안으로 바꾼다 (원장 전용). 아무것도 저장하지 않는다 — 화면이 편집기에 넣어 검토한 뒤 저장한다.
 *
 * multipart/form-data: file (docx · hwp · hwpx · md · txt, 4MB 이하)
 * 응답: { title, body, truncated } — body 는 문서 하나의 글자 수 한도보다 조금 짧게 자른 것
 */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "권한이 없습니다" }, { status: 401 });
  if (!isFullAccess(session.user.role)) return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });

  const file = await request
    .formData()
    .then((form) => form.get("file"))
    .catch(() => null);
  if (!(file instanceof File)) return NextResponse.json({ error: "파일을 골라 주세요" }, { status: 400 });
  if (file.size > DOC_IMPORT_MAX_BYTES) {
    return NextResponse.json({ error: "4MB 이하 파일만 올릴 수 있어요" }, { status: 413 });
  }

  try {
    const { title, markdown } = extractDocument(file.name, new Uint8Array(await file.arrayBuffer()));
    return NextResponse.json({
      title,
      body: markdown.slice(0, IMPORT_BODY_MAX_LEN),
      truncated: markdown.length > IMPORT_BODY_MAX_LEN,
    });
  } catch (error) {
    if (error instanceof DocImportError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("[inquiry-knowledge/import]", error);
    return NextResponse.json({ error: "파일을 읽지 못했어요" }, { status: 500 });
  }
}
