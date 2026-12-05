"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import ImageExt from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "tiptap-markdown";
import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import "./notion-editor.css";

interface Props {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** false 면 이미지 첨부(버튼·끌어다 놓기·붙여넣기)를 끈다 — 글만 쓰는 곳 */
  image?: boolean;
}

export function MarkdownEditor({ value, onChange, placeholder, image = true }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // onChange가 부모에서 매 렌더마다 새 함수로 생성되어도
  // useEditor 내부 onUpdate가 최신 참조를 쓰도록 ref로 고정
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const editor = useEditor({
    extensions: [
      StarterKit,
      ImageExt.configure({ inline: false, HTMLAttributes: { class: "my-x2 max-w-full rounded-r3" } }),
      Placeholder.configure({
        placeholder: placeholder ?? "내용을 입력하세요... (# 제목, **굵게**, - 목록, > 인용 등)",
      }),
      Markdown.configure({ html: true, transformPastedText: true }),
    ],
    content: value || "",
    immediatelyRender: false,
    onUpdate({ editor }) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onChangeRef.current((editor.storage as any).markdown.getMarkdown() as string);
    },
  });

  // 외부 value 변화를 에디터에 반영.
  // 단, 에디터가 포커스 상태면 사용자가 입력 중이므로 덮어쓰지 않는다.
  // emitUpdate=false로 onUpdate 재진입(피드백 루프) 방지.
  useEffect(() => {
    if (!editor) return;
    if (editor.isFocused) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const current = (editor.storage as any).markdown.getMarkdown() as string;
    if (value !== current) {
      editor.commands.setContent(value || "", { emitUpdate: false });
    }
  }, [value, editor]);

  async function handleImageFile(file: File) {
    if (!editor) return;
    setUploading(true);
    try {
      // HEIC/HEIF 는 Chrome/Firefox 인라인 렌더 미지원 → 브라우저에서 JPEG 변환 후 업로드
      let toUpload: File = file;
      const isHeic =
        file.type === "image/heic" ||
        file.type === "image/heif" ||
        /\.(heic|heif)$/i.test(file.name);
      if (isHeic) {
        try {
          const { heicTo } = await import("heic-to");
          const jpegBlob = await heicTo({ blob: file, type: "image/jpeg", quality: 0.88 });
          toUpload = new File(
            [jpegBlob],
            file.name.replace(/\.(heic|heif)$/i, ".jpg"),
            { type: "image/jpeg" },
          );
        } catch (err) {
          console.warn("[markdown-editor] HEIC 변환 실패, 원본 시도:", err);
          // 변환 실패 시 원본 그대로 — 서버 sharp fallback 시도
        }
      }

      const fd = new FormData();
      fd.append("file", toUpload);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "업로드 실패");
      editor.chain().focus().setImage({ src: json.url, alt: "이미지" }).run();
      toast.success("이미지가 첨부되었습니다");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "업로드 실패");
    } finally {
      setUploading(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    handleImageFile(file);
  }

  function handleDrop(e: React.DragEvent) {
    if (!image) return;
    const file = e.dataTransfer.files?.[0];
    if (!file?.type.startsWith("image/")) return;
    e.preventDefault();
    handleImageFile(file);
  }

  // 클립보드에서 이미지를 붙여넣으면 자동 업로드.
  // 이미지가 없으면 기본 텍스트 붙여넣기로 넘김 (tiptap이 처리).
  function handlePaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items || !image) return;
    for (const item of Array.from(items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleImageFile(file);
          return;
        }
      }
    }
  }

  return (
    // SEED TextInput(outline) 규격 — 1px stroke-neutral-weak, 입력 중 2px stroke-neutral-contrast.
    // 윤곽선은 outline(안쪽 오프셋)으로 그려 툴바 배경에 가려지지 않게 한다.
    <div className="overflow-hidden rounded-r2 bg-bg-layer-default outline outline-1 -outline-offset-1 outline-stroke-neutral-weak transition-[outline-color] focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-stroke-neutral-contrast">
      {/* Toolbar */}
      {/* 이미지 첨부를 끄면 남는 건 넓은 화면의 문법 안내뿐이라, 좁은 화면에서는 빈 띠가 되지 않게 숨긴다 */}
      <div
        className={`${image ? "flex" : "hidden sm:flex"} flex-wrap items-center gap-x-x2 gap-y-x1 border-b border-stroke-neutral-muted bg-bg-layer-fill px-x2 py-x1_5`}
      >
        {image && (
          <>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading || !editor}
          className="inline-flex h-8 items-center gap-x1_5 rounded-r2 px-x2_5 t3-medium text-fg-neutral-muted transition-colors hover:bg-bg-transparent-pressed hover:text-fg-neutral disabled:pointer-events-none disabled:text-fg-disabled"
        >
          {uploading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ImageIcon className="size-4" />
          )}
          {uploading ? "올리는 중…" : "이미지 첨부"}
        </button>
        <span className="select-none t2-regular text-fg-placeholder">드래그 · Ctrl+V</span>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
          </>
        )}
        <span className="ml-auto hidden select-none pr-x1 t2-regular text-fg-placeholder sm:inline">
          # 제목 &nbsp;·&nbsp; **굵게** &nbsp;·&nbsp; _기울임_ &nbsp;·&nbsp; - 목록 &nbsp;·&nbsp; &gt; 인용
        </span>
      </div>

      {/* Editable content */}
      <div onDrop={handleDrop} onDragOver={(e) => e.preventDefault()} onPaste={handlePaste}>
        <EditorContent
          editor={editor}
          className="notion-editor-content min-h-[200px] px-x4 py-x3 focus-within:outline-none"
        />
      </div>
    </div>
  );
}
