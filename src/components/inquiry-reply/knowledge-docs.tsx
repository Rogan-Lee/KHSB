"use client";

// 문의 답변의 지식 문서 (원장급) — 문서(제목 + 마크다운 본문) 카드 목록, 편집 창, 파일에서 가져오기.
// 조각내기·검색은 src/lib/inquiry-knowledge.ts, 저장은 saveKnowledgeDoc · deleteKnowledgeDoc,
// 파일을 글로 바꾸는 일은 POST /api/inquiry-knowledge/import 가 한다.

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Plus, Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MarkdownEditor } from "@/components/ui/markdown-editor";
import { ConfirmDialog } from "@/components/backoffice/confirm-dialog";
import { EmptyState, FormField, SearchField, Section, StatusBadge } from "@/components/backoffice/ui";
import { deleteKnowledgeDoc, saveKnowledgeDoc } from "@/actions/inquiry-reply";
import {
  KNOWLEDGE_BODY_MAX_LEN,
  KNOWLEDGE_MAX_DOCS,
  KNOWLEDGE_TITLE_MAX_LEN,
  LEGACY_DOC_ID,
  type KnowledgeDoc,
} from "@/lib/inquiry-knowledge";
import { cn, formatDate } from "@/lib/utils";

const BODY_PLACEHOLDER = "제목은 #, 목록은 - 로 적을 수 있어요. 한 문단에 한 가지 내용만 적으면 잘 찾아요.";
/** 문서가 이보다 많으면 검색 칸을 보여 준다 */
const SEARCH_FROM = 6;

const IMPORT_ACCEPT = ".docx,.hwp,.hwpx,.md,.txt";
const IMPORT_MAX_BYTES = 4 * 1024 * 1024;
const IMPORT_FAILED = "파일을 올리지 못했어요. 잠시 뒤 다시 시도해 주세요";

// 서버와 브라우저 표시가 같게 로케일을 정해 둔다
const count = (n: number) => n.toLocaleString("ko-KR");

/** id 가 없으면 새 문서 */
type Draft = Pick<KnowledgeDoc, "title" | "body"> & { id?: string };
type Imported = { title: string; body: string; truncated: boolean };

/** 카드 미리보기 — 마크다운 표시(#, -, *, |, > 등)를 걷어 낸 글 앞 세 줄 */
function previewLines(body: string) {
  const lines: string[] = [];
  for (const raw of body.split("\n")) {
    const line = raw
      .slice(0, 200)
      .replace(/^[\s>#]*([-*+]\s+)?/, "") // 줄 머리의 제목·인용·목록 표시
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // 링크·이미지는 글자만
      .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\\([^\w\s]|$)/g, "$1") // 편집기가 ~ [ ] 같은 글자 앞에 붙이는 \
      .replace(/\*+|`+|~~|__/g, "")
      .replace(/\|/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    // 빈 줄·구분선·표의 구분 줄은 건너뛴다
    if (/[^\s\-:=_]/.test(line)) lines.push(line);
    if (lines.length === 3) break;
  }
  return lines;
}

const LIST_OR_QUOTE = /^\s*([-*+]\s|\d+[.)]\s|>)/;
const DEEP_INDENT = /^(\t| {4,})\s*/;

/**
 * 편집기에 넘기기 전 손질 — 저장된 글은 건드리지 않고 편집기에 보이는 모양만 맞춘다(고쳐서 저장하면 이 모양으로 남는다).
 *  · 마크다운은 줄바꿈 하나를 띄어쓰기로 읽어서, 줄마다 적어 둔 예전 글·파일에서 가져온 글이 한 덩어리로 붙는다
 *    → 줄바꿈 하나를 문단 나눔(빈 줄)으로 바꿔 줄을 살린다. 목록·인용·코드 블록과 편집기가 만든 줄바꿈(줄 끝 \)은 그대로 둔다.
 *  · 편집기에는 표가 없어 표의 칸이 띄어쓰기도 없이 붙는다 → 구분 줄(| --- |)은 빼고 "칸 | 칸" 줄글로 편다.
 *  · 빈 줄 뒤 깊은 들여쓰기는 코드 블록으로, 줄 머리의 날짜는 번호 목록으로 읽힌다 → 들여쓰기를 떼고 날짜의 점을 글자로 둔다.
 * ponytail: 줄 머리만 보고 가린다 — HTML 블록처럼 여러 줄이 한 덩어리인 문법까지는 모른다(지식 문서에는 안 나온다).
 * 표를 표로 고치게 하려면 편집기(markdown-editor.tsx)에 표 확장을 넣고 여기 표 손질을 뺀다.
 */
function toEditorMarkdown(text: string) {
  const out: string[] = [];
  let inFence = false;
  let inList = false;
  let prev = "";
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    let line = raw;
    if (!inFence) {
      if (/^[\s|:-]+$/.test(line) && line.includes("|") && line.includes("-")) continue; // 표의 구분 줄
      if (/^\s*\|/.test(line)) line = line.replace(/^\s*\|\s*/, "").replace(/\s*\|\s*$/, "");
      // "2026. 3. 2. 개강" 같은 날짜가 번호 목록 속 번호 목록으로 읽혀 깨지지 않게 첫 점을 글자로 둔다
      line = line.replace(/^(\s*\d+)(\.\s+\d+\.)/, "$1\\$2");
      const marked = LIST_OR_QUOTE.test(line);
      const sameBlock = marked && (LIST_OR_QUOTE.test(prev) || /^\s+\S/.test(prev));
      const split = !!prev.trim() && !!line.trim() && !/(\\| {2})$/.test(prev) && !sameBlock;
      if (split) out.push("");
      if (!marked && (split || !inList)) line = line.replace(DEEP_INDENT, "");
      // 들여쓰지 않은 줄글이 나오면 목록이 끝난 것
      if (marked) inList = true;
      else if (/^\S/.test(line)) inList = false;
    }
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    out.push(line);
    prev = line;
  }
  return out.join("\n");
}

/** 파일을 서버에 보내 글로 바꿔 받는다 — 실패하면 안내를 띄우고 null */
async function requestImport(file: File): Promise<Imported | null> {
  if (!/\.(docx|hwpx?|md|txt)$/i.test(file.name)) {
    toast.error("docx, hwp, hwpx, md, txt 파일만 올릴 수 있어요");
    return null;
  }
  if (file.size > IMPORT_MAX_BYTES) {
    toast.error("4MB 이하 파일만 올릴 수 있어요");
    return null;
  }
  try {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/inquiry-knowledge/import", {
      method: "POST",
      body: form,
      // 응답이 끝내 안 오면 화면이 "읽는 중"에 묶이지 않게
      signal: AbortSignal.timeout(60_000),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && typeof data?.body === "string") {
      return {
        title: String(data.title ?? "").slice(0, KNOWLEDGE_TITLE_MAX_LEN),
        body: data.body,
        truncated: data.truncated === true,
      };
    }
    toast.error(typeof data?.error === "string" ? data.error : IMPORT_FAILED);
  } catch {
    toast.error(IMPORT_FAILED);
  }
  return null;
}

function notifyImported(file: Imported) {
  toast.success("가져왔어요. 내용을 확인하고 저장해 주세요");
  if (file.truncated) {
    toast.warning(`너무 길어 앞부분 ${count(KNOWLEDGE_BODY_MAX_LEN)}자만 가져왔어요. 나눠서 올려 주세요`);
  }
}

/** 파일 고르기 → 글로 바꿔 받기. 숨긴 파일 칸(input)과 진행 상태를 돌려준다 */
function useDocImport(inputId: string, onImported: (file: Imported) => void) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  return {
    importing,
    pick: () => inputRef.current?.click(),
    input: (
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={IMPORT_ACCEPT}
        className="hidden"
        tabIndex={-1}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // 같은 파일을 다시 고를 수 있게
          if (!file) return;
          setImporting(true);
          const imported = await requestImport(file);
          setImporting(false);
          if (imported) onImported(imported);
        }}
      />
    ),
  };
}

export function KnowledgeDocs({ docs }: { docs: KnowledgeDoc[] }) {
  const [editing, setEditing] = useState<Draft | null>(null);
  const [query, setQuery] = useState("");
  // 아무것도 저장하지 않는다 — 가져온 글을 새 문서 편집 창에 채워 열기만 한다
  const upload = useDocImport("knowledge-import-file", (file) => {
    setEditing({ title: file.title, body: file.body });
    notifyImported(file);
  });
  const full = docs.length >= KNOWLEDGE_MAX_DOCS;
  const q = query.trim().toLowerCase();
  const shown = q ? docs.filter((d) => d.title.toLowerCase().includes(q) || d.body.toLowerCase().includes(q)) : docs;

  return (
    <Section
      title={
        <>
          지식 문서
          <span className="t4-regular tabular-nums text-fg-neutral-subtle">
            {docs.length}/{KNOWLEDGE_MAX_DOCS}
          </span>
        </>
      }
      actions={
        <>
          <Button variant="secondary" disabled={full || upload.importing} onClick={upload.pick}>
            <Upload />
            {upload.importing ? "읽는 중…" : "파일 올리기"}
          </Button>
          {upload.input}
          <Button
            variant="outline"
            disabled={full || upload.importing}
            onClick={() => setEditing({ title: "", body: "" })}
          >
            <Plus />
            문서 추가
          </Button>
        </>
      }
      flush
    >
      {/* Section 의 description 에 두면 좁은 화면에서 버튼이 설명 아래로 밀린다 */}
      <p className="-mt-x2 px-x5 pb-x4 t4-regular text-fg-neutral-subtle">
        문의가 오면 관련 있는 부분만 찾아 근거로 써요. 한 문서에 한 주제로, 짧은 문단으로 나눠 적으면 잘 찾아요.
        <span className="mt-x1 block">
          docx·hwp·hwpx·md·txt 파일을 올리면 글만 가져와요. 표와 서식은 일부 풀릴 수 있어요.
        </span>
      </p>
      {docs.length > SEARCH_FROM && (
        <div className="px-x5 pb-x3">
          <SearchField
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery("")}
            // 휴대폰 키보드가 칸을 가리지 않게
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}
            placeholder="제목이나 내용으로 찾기"
            aria-label="문서 검색"
            enterKeyHint="search"
            autoComplete="off"
            // 모바일은 16px (iOS 확대 방지)
            className="max-md:[&_input]:t5-regular"
          />
        </div>
      )}
      {docs.length === 0 ? (
        <EmptyState
          compact
          icon={FileText}
          title="아직 문서가 없어요"
          description="운영 시간, 이용 규정, 자주 묻는 질문처럼 주제별로 나눠 적어 주세요."
        />
      ) : shown.length === 0 ? (
        <EmptyState compact icon={Search} title="찾는 문서가 없어요" description="다른 낱말로 찾아 보세요." />
      ) : (
        <ul className="grid grid-cols-1 gap-x3 px-x5 pb-x5 md:grid-cols-2">
          {shown.map((doc) => (
            <li key={doc.id} className="min-w-0">
              {/* 파일을 읽는 동안에는 열지 않는다 — 다 읽으면 그 글로 편집 창이 열린다 */}
              <DocCard doc={doc} disabled={upload.importing} onOpen={() => setEditing(doc)} />
            </li>
          ))}
        </ul>
      )}
      {editing && <DocEditor doc={editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}

/** 문서 카드 — 수정일 · 제목 · 본문 앞 세 줄 · 글자 수. 카드 전체가 버튼이다 */
function DocCard({ doc, disabled, onOpen }: { doc: KnowledgeDoc; disabled: boolean; onOpen: () => void }) {
  const lines = previewLines(doc.body);
  const meta = doc.id === LEGACY_DOC_ID ? "예전 시설 안내" : doc.updatedAt ? `${formatDate(doc.updatedAt)} 수정` : null;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onOpen}
      aria-label={`${doc.title} 문서 수정`}
      className="flex h-full w-full min-w-0 flex-col gap-x2 rounded-r3 border border-stroke-neutral-muted bg-bg-layer-default p-x4 text-left transition-colors hover:bg-bg-layer-default-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus-ring disabled:pointer-events-none"
    >
      {meta && <span className="truncate t3-regular tabular-nums text-fg-neutral-subtle">{meta}</span>}
      <span className="truncate t5-bold text-fg-neutral">{doc.title}</span>
      {lines.length > 0 && (
        <span className="flex min-w-0 flex-col gap-x0_5 border-l-2 border-stroke-brand-solid pl-x2_5">
          {lines.map((line, i) => (
            <span key={i} className="truncate t4-regular text-fg-neutral-muted">
              {line}
            </span>
          ))}
        </span>
      )}
      <span className="mt-auto flex pt-x1">
        <StatusBadge>{count(doc.body.length)}자</StatusBadge>
      </span>
    </button>
  );
}

/** 문서 편집 창 — 열 때마다 새로 그려서 적던 글이 다른 문서로 넘어가지 않는다 */
function DocEditor({ doc, onClose }: { doc: Draft; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState(doc.title);
  // 고치기 전에는 저장된 글 그대로, 고친 뒤에는 편집기가 내놓은 마크다운
  const [body, setBody] = useState(doc.body);
  const [editorKey, setEditorKey] = useState(0);
  const [askDelete, setAskDelete] = useState(false);
  /** 적어 둔 내용을 바꿀지 묻는 동안 들고 있는 파일 내용 */
  const [incoming, setIncoming] = useState<Imported | null>(null);

  function applyImport(file: Imported) {
    if (!title.trim()) setTitle(file.title);
    setBody(file.body);
    // 편집기는 입력 중일 때 밖에서 준 값을 받지 않는다 — 새로 그려서 내용을 바꾼다
    setEditorKey((k) => k + 1);
    setIncoming(null);
    notifyImported(file);
  }

  const fileImport = useDocImport("knowledge-doc-import-file", (file) => {
    if (body.trim()) setIncoming(file);
    else applyImport(file);
  });
  // 파일을 읽는 동안에도 저장·닫기를 막아, 닫힌 창에 뒤늦게 내용이 들어오지 않게 한다
  const busy = pending || fileImport.importing;
  const over = body.length > KNOWLEDGE_BODY_MAX_LEN;
  // 파일에서 가져와 연 새 문서는 아직 저장 전이라 고친 것으로 본다
  const dirty = title !== doc.title || body !== doc.body || (!doc.id && !!doc.body);
  const canSave = !busy && !over && !!title.trim() && !!body.trim();

  function save() {
    startTransition(async () => {
      // 요청이 실패해도 오류 화면으로 넘어가 적어 둔 글을 잃지 않게 잡는다
      const result = await saveKnowledgeDoc({ id: doc.id, title, body }).catch(() => ({
        ok: false as const,
        error: "저장하지 못했습니다",
      }));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("저장했어요");
      onClose();
      router.refresh();
    });
  }

  function remove() {
    const id = doc.id;
    if (!id) return;
    startTransition(async () => {
      const result = await deleteKnowledgeDoc(id).catch(() => ({ ok: false as const, error: "지우지 못했습니다" }));
      if (!result.ok) {
        toast.error(result.error);
        setAskDelete(false);
        return;
      }
      toast.success("지웠어요");
      onClose();
      router.refresh();
    });
  }

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
        <DialogContent
          // 휴대폰에서는 화면을 거의 다 쓰고(노치·홈 표시줄은 비운다), 넓은 화면에서는 긴 글을 읽기 좋게 넓힌다
          className="max-sm:max-h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-sm:w-[calc(100vw-1rem)] max-sm:p-x4 sm:max-w-3xl"
          aria-describedby={undefined}
          // 길게 적은 글이 바깥을 잘못 눌러 사라지지 않게 — 고친 뒤에는 취소·닫기 버튼으로만 닫는다
          onInteractOutside={(e) => dirty && e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>{doc.id ? "문서 수정" : "문서 추가"}</DialogTitle>
          </DialogHeader>
          <form
            className="flex min-w-0 flex-col gap-x4"
            // 휴대폰 키보드가 입력칸을 가리지 않게. 긴 글은 편집 칸 안에서 따로 스크롤되므로 글 전체가 아니라 칸을 화면 안으로 들인다
            onFocus={(e) => {
              const el = e.target as HTMLElement;
              (el.closest("#knowledge-doc-body") ?? el).scrollIntoView?.({ block: "nearest" });
            }}
            onSubmit={(e) => {
              e.preventDefault();
              if (canSave) save();
            }}
          >
            <FormField label="제목" htmlFor="knowledge-doc-title">
              <Input
                id="knowledge-doc-title"
                value={title}
                maxLength={KNOWLEDGE_TITLE_MAX_LEN}
                disabled={busy}
                placeholder="예: 운영 시간"
                enterKeyHint="next"
                autoComplete="off"
                onChange={(e) => setTitle(e.target.value)}
                // 모바일은 16px (iOS 확대 방지)
                className="t5-regular md:t4-regular"
              />
            </FormField>
            {/* FormField 는 라벨 옆에 버튼을 둘 수 없어 같은 간격·글자로 직접 짠다 */}
            <div className="flex min-w-0 flex-col gap-x2">
              <div className="flex items-center justify-between gap-x3">
                <span id="knowledge-doc-body-label" className="t4-medium text-fg-neutral">
                  내용
                </span>
                <Button type="button" variant="ghost" disabled={busy} onClick={fileImport.pick} className="-mr-x2">
                  <Upload />
                  {fileImport.importing ? "읽는 중…" : "파일에서 가져오기"}
                </Button>
                {fileImport.input}
              </div>
              {/*
                편집 칸만 창 안에서 스크롤된다 — 제목과 아래 버튼이 늘 보이게, 화면 높이에서 창의 나머지 높이
                (휴대폰 약 22.5rem · 넓은 화면 약 25rem)를 뺀 만큼만 키운다. 모자라면 창 전체가 스크롤된다.
                휴대폰에서는 글자를 16px 로 (iOS 확대 방지) — 편집기 CSS 가 레이어 밖이라 ! 로 덮는다.
              */}
              <div
                id="knowledge-doc-body"
                role="group"
                aria-labelledby="knowledge-doc-body-label"
                inert={busy}
                className="min-w-0 [&_.notion-editor-content]:max-h-[calc(100dvh-23rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] [&_.notion-editor-content]:overflow-y-auto sm:[&_.notion-editor-content]:max-h-[calc(100dvh-25.5rem)] [&_.tiptap]:min-h-44 max-md:[&_.tiptap]:text-size-t5!"
              >
                <MarkdownEditor
                  key={editorKey}
                  value={toEditorMarkdown(body)}
                  onChange={setBody}
                  placeholder={BODY_PLACEHOLDER}
                  image={false}
                />
              </div>
              <p className="flex items-start justify-between gap-x3 t3-regular text-fg-neutral-subtle">
                <span aria-live="polite" className="text-fg-critical">
                  {over && `문서 하나는 ${count(KNOWLEDGE_BODY_MAX_LEN)}자까지예요. 나눠서 저장해 주세요.`}
                </span>
                <span id="knowledge-doc-count" className={cn("shrink-0 tabular-nums", over && "text-fg-critical")}>
                  {count(body.length)}/{count(KNOWLEDGE_BODY_MAX_LEN)}
                </span>
              </p>
            </div>
            {/* 좁은 화면에서도 한 줄로 — 세로로 쌓으면 편집 칸이 그만큼 줄어든다 */}
            <DialogFooter className="flex-row justify-end">
              {doc.id && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setAskDelete(true)}
                  className="mr-auto text-fg-critical"
                >
                  삭제
                </Button>
              )}
              <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
                취소
              </Button>
              <Button type="submit" disabled={!canSave}>
                {pending ? "저장 중…" : "저장"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={askDelete}
        onOpenChange={setAskDelete}
        title="이 문서를 지울까요?"
        description="지우면 되돌릴 수 없어요."
        confirmLabel="삭제"
        pendingLabel="삭제 중…"
        destructive
        pending={pending}
        onConfirm={remove}
      />
      <ConfirmDialog
        open={!!incoming}
        onOpenChange={(o) => !o && setIncoming(null)}
        title="적어 둔 내용을 파일 내용으로 바꿀까요?"
        description="바꾸면 지금 내용은 되돌릴 수 없어요."
        confirmLabel="바꾸기"
        onConfirm={() => incoming && applyImport(incoming)}
      />
    </>
  );
}
