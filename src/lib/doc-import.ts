// 파일(docx·hwp·hwpx·md·txt)에서 글을 뽑아 가벼운 마크다운으로 돌려준다 — 지식 문서를 다시 치지 않고 올리려는 용도.
// 순수 함수만 둔다 (Next·Prisma 없음). node:zlib·cfb 를 쓰므로 서버에서만 import 한다 (클라이언트 컴포넌트에서 쓰지 않는다).
//
// ponytail: XML 은 파서 없이 태그를 차례로 훑는다 — 접두사가 w: / hp: 인 보통 저장본(워드·한컴)만 읽는다.
// 다른 접두사를 쓰는 생성기가 나오면 네임스페이스를 해석하는 XML 파서로 올린다.

import { inflateRawSync } from "node:zlib";
import { read as readCfb } from "cfb";
import { unzipSync } from "fflate";
import { KNOWLEDGE_TITLE_MAX_LEN } from "@/lib/inquiry-knowledge";

/** message 는 사용자에게 그대로 보여 주는 한국어 */
export class DocImportError extends Error {}
// Vercel 이 4.5MB 넘는 요청을 함수에 닿기 전에 막는다 — 그보다 작게 잡아 우리 안내 문구가 나가게 한다
export const DOC_IMPORT_MAX_BYTES = 4 * 1024 * 1024;
export const DOC_IMPORT_EXTENSIONS = [".docx", ".hwp", ".hwpx", ".md", ".txt"] as const;

/** 압축을 푼 XML·본문 한 덩어리의 상한 — 작은 파일이 수 GB 로 풀리는 압축 폭탄을 막는다 */
const MAX_INFLATED_BYTES = 50 * 1024 * 1024;

const last = <T>(items: T[]): T | undefined => items[items.length - 1];

// ── md · txt ─────────────────────────────────────────────

function decodeText(bytes: Uint8Array): string {
  // 메모장에서 "유니코드"로 저장한 파일
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes); // 한글 윈도우의 ANSI(CP949) 저장본
  }
}

// ── docx · hwpx (zip 안의 XML) ───────────────────────────

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodeXml = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex?: string, dec?: string, name?: string) =>
    name ? (ENTITIES[name] ?? whole) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)),
  );

/** 칸 하나는 문단을 "\n" 으로 이은 글. row 는 hwpx 의 칸 주소 때문에 듬성할 수 있다 */
type Table = { rows: string[][]; row: string[]; cell: string[] | null; col: number; span: number };
type Para = { text: string; heading: number; list: boolean; level: number };

function tableLines(rows: string[][]): string[] {
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => (r[i] ?? "").replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|")).join(" | ")} |`;
  return [line(rows[0]), `| ${Array<string>(width).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)];
}

/**
 * 워드(w:) · 한글(hp:) 본문 XML → 마크다운. 문단은 한 줄, 표는 GFM 표.
 * ponytail: 워드 제목은 스타일 ID 로만 알아본다(styles.xml 이름 대조 없음), 번호 목록의 번호는 그리지 않고 "- " 로,
 * 스타일에 걸린 번호 매기기·각주·머리말은 빠진다. hwpx 는 제목·목록 구분 없이 줄글. 필요해지면 styles.xml / header.xml 을 읽는다.
 */
function xmlToMarkdown(xml: string, ns: "w" | "hp"): string {
  const [P, T, TBL, TR, TC] = ["p", "t", "tbl", "tr", "tc"].map((tag) => `${ns}:${tag}`);
  const out: string[] = [];
  const paras: Para[] = []; // 글상자·표 안 문단은 바깥 문단 안에 겹쳐 있다
  const tables: Table[] = [];
  let inText = false;
  let skip = 0;
  // 표의 칸 안이면 그 칸으로, 아니면 본문으로
  const emit = (...lines: string[]) => (last(tables)?.cell ?? out).push(...lines);

  const endPara = () => {
    const p = paras.pop();
    if (!p) return;
    const text = p.text.trim();
    if (!text || last(tables)?.cell) emit(text);
    else if (p.heading) emit("", `${"#".repeat(p.heading)} ${text.replace(/\s*\n\s*/g, " ")}`, "");
    else emit(p.list ? `${"  ".repeat(p.level)}- ${text}` : text);
  };
  const endCell = () => {
    const t = last(tables);
    if (!t?.cell) return;
    const text = t.cell.join("\n").trim();
    if (t.col >= 0 && t.col < 256) t.row[t.col] = text;
    else t.row.push(text, ...Array<string>(Math.min(Math.max(t.span, 1), 64) - 1).fill("")); // 가로로 합친 칸은 빈 칸으로 자리를 채운다
    t.cell = null;
  };
  const endTable = () => {
    const t = tables.pop();
    if (!t) return;
    const rows = t.rows.map((r) => Array.from(r, (c) => c ?? ""));
    const filled = rows.flat().filter(Boolean);
    if (!filled.length) return;
    // ponytail: 표 안의 표는 바깥 칸에 한 줄로 편다
    if (tables.length) emit(filled.join(" "));
    // 글상자처럼 쓴 한 칸짜리 표는 그냥 글로
    else if (filled.length === 1) emit("", filled[0], "");
    else emit("", ...tableLines(rows), "");
  };

  for (const [, close, name, attrs, selfClose, text] of xml.matchAll(/<(\/?)([\w:.-]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    if (text !== undefined) {
      const para = last(paras);
      if (inText && !skip && para) para.text += decodeXml(text);
      continue;
    }
    // 글상자의 옛 형식 대체본 — 같은 글이 한 번 더 들어 있다
    if (name === "mc:Fallback") {
      if (!selfClose) skip += close ? -1 : 1;
      continue;
    }
    if (skip) continue;
    const table = last(tables);
    if (close) {
      if (name === P) endPara();
      else if (name === T) inText = false;
      else if (name === TC) endCell();
      else if (name === TR && table?.row.length) table.rows.push(table.row);
      else if (name === TBL) endTable();
      continue;
    }
    const para = last(paras);
    const attr = (key: string) => new RegExp(`\\b${key}="([^"]*)"`).exec(attrs)?.[1];
    switch (name) {
      case P:
        paras.push({ text: "", heading: 0, list: false, level: 0 });
        if (selfClose) endPara();
        break;
      case T:
        inText = !selfClose;
        break;
      case "w:br":
      case "w:cr":
      case "hp:lineBreak":
        if (para) para.text += "\n";
        break;
      case "w:tab":
        // 문단 속성의 탭 위치 정의(<w:tab w:pos=…/>)는 글이 아니다
        if (para && !attrs.includes("w:pos")) para.text += " ";
        break;
      case "hp:tab":
      case "hp:fwSpace":
      case "hp:nbSpace":
        if (para) para.text += " ";
        break;
      case "w:pStyle":
        // Heading1 · "제목 1" · 한글 워드의 제목 스타일 ID "1"
        if (para) para.heading = Number(/^(?:heading|제목)?\s*([1-3])$/i.exec(attr("w:val") ?? "")?.[1] ?? 0);
        break;
      case "w:numId":
        if (para) para.list = attr("w:val") !== "0"; // 0 = 번호 매기기를 끈 문단
        break;
      case "w:ilvl":
        if (para) para.level = Math.min(Number(attr("w:val")) || 0, 8);
        break;
      case TBL:
        // hwpx 는 표가 문단 안에 들어 있다 — 표 앞에 적힌 글을 먼저 낸다
        if (para?.text.trim()) {
          emit(para.text.trim());
          para.text = "";
        }
        tables.push({ rows: [], row: [], cell: null, col: -1, span: 1 });
        break;
      case TR:
        if (table) table.row = [];
        break;
      case TC:
        if (table) Object.assign(table, { cell: [], col: -1, span: 1 });
        break;
      case "w:gridSpan":
        if (table) table.span = Number(attr("w:val")) || 1;
        break;
      case "hp:cellAddr":
        // 세로로 합친 칸은 다음 행에 아예 없어서, 칸 주소로 자리를 잡는다
        if (table) table.col = Number(attr("colAddr") ?? -1);
        break;
    }
  }
  return out.join("\n");
}

/** zip 에서 이름이 맞는 XML 만 풀어 번호 순으로 돌려준다 */
function unzipXml(bytes: Uint8Array, wanted: RegExp): string[] {
  const files = unzipSync(bytes, { filter: (f) => wanted.test(f.name) && f.originalSize <= MAX_INFLATED_BYTES });
  const order = (name: string) => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0);
  const names = Object.keys(files).sort((a, b) => order(a) - order(b));
  if (!names.length) throw new Error("본문 XML 이 없다");
  return names.map((name) => new TextDecoder().decode(files[name]));
}

// ── hwp (HWP 5.x 바이너리: CFB 안의 레코드 스트림) ───────

const HWPTAG_PARA_HEADER = 66; // 0x10 + 50
const HWPTAG_PARA_TEXT = 67; // 0x10 + 51

/** PARA_TEXT 레코드(UTF-16LE) 한 개 → 문단 글. 제어 문자는 종류에 따라 1칸 또는 8칸을 차지한다 */
function hwpParaText(view: DataView, start: number, size: number): string {
  let out = "";
  for (let i = 0; i + 2 <= size; i += 2) {
    const c = view.getUint16(start + i, true);
    if (c >= 32) out += String.fromCharCode(c);
    else if (c === 10) out += "\n"; // 줄 바꿈
    else if (c === 24) out += "-"; // 하이픈
    else if (c === 30 || c === 31) out += " "; // 묶음 빈칸 · 고정폭 빈칸
    else if (c !== 0 && c !== 13 && c < 24) {
      // 1~9 · 11~12 · 14~23: 표·그림·필드 같은 개체 자리 — 8칸짜리 (9 는 탭)
      if (c === 9) out += " ";
      i += 14;
    }
  }
  return out;
}

/**
 * BodyText 의 Section 스트림(압축을 푼 것) → 문단마다 한 줄.
 * ponytail: 표 구조는 되살리지 않는다(칸의 글이 줄마다 따로 나온다). 문단 번호·글머리표·자동 번호도 글에 없어서 빠진다.
 * 표가 중요해지면 CTRL_HEADER('tbl ') · LIST_HEADER 의 칸 주소를 읽어 GFM 표로 올린다.
 */
export function hwpSectionText(buf: Uint8Array): string {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const lines: string[] = [];
  let awaitingText = false;
  for (let pos = 0; pos + 4 <= buf.length; ) {
    const header = view.getUint32(pos, true);
    pos += 4;
    const tag = header & 0x3ff;
    let size = header >>> 20;
    if (size === 0xfff) {
      size = view.getUint32(pos, true);
      pos += 4;
    }
    if (tag === HWPTAG_PARA_HEADER) {
      // 글이 없는 문단은 PARA_TEXT 가 없다 — 빈 줄로 남긴다
      lines.push("");
      awaitingText = true;
    } else if (tag === HWPTAG_PARA_TEXT) {
      const text = hwpParaText(view, pos, Math.min(size, buf.length - pos));
      if (awaitingText) lines[lines.length - 1] = text;
      else lines.push(text);
      awaitingText = false;
    }
    pos += size;
  }
  return lines.join("\n");
}

function hwpText(bytes: Uint8Array): string {
  const cfb = readCfb(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), { type: "buffer" });
  const streams = (path: RegExp) =>
    cfb.FullPaths.flatMap((full, i) => {
      const m = path.exec(full);
      return m ? [{ order: Number(m[1] ?? 0), data: Buffer.from(cfb.FileIndex[i].content) }] : [];
    }).sort((a, b) => a.order - b.order);

  const header = streams(/^[^/]*\/FileHeader$/)[0]?.data;
  if (header?.toString("latin1", 0, 17) !== "HWP Document File") throw new Error("HWP 5 파일이 아니다");
  const flags = header.readUInt32LE(36);
  // bit1 = 암호, bit2 = 배포용 문서(본문이 ViewText 에 암호화돼 있다)
  if (flags & 0b110) {
    throw new DocImportError("암호가 걸렸거나 배포용인 한글 파일은 읽을 수 없어요. hwpx 나 docx 로 저장해 올려 주세요");
  }
  const sections = streams(/\/BodyText\/Section(\d+)$/);
  if (!sections.length) throw new Error("BodyText 가 없다");
  return sections
    .map(({ data }) => hwpSectionText(flags & 1 ? inflateRawSync(data, { maxOutputLength: MAX_INFLATED_BYTES }) : data))
    .join("\n");
}

// ── 공통 ─────────────────────────────────────────────────

const READERS: Record<(typeof DOC_IMPORT_EXTENSIONS)[number], (bytes: Uint8Array) => string> = {
  ".docx": (bytes) => unzipXml(bytes, /^word\/document\d*\.xml$/).map((xml) => xmlToMarkdown(xml, "w")).join("\n"),
  ".hwpx": (bytes) => unzipXml(bytes, /^Contents\/section\d+\.xml$/i).map((xml) => xmlToMarkdown(xml, "hp")).join("\n"),
  ".hwp": hwpText,
  ".md": decodeText,
  ".txt": decodeText,
};

/** 파일 이름의 확장자로 형식을 정한다. title = 확장자를 뗀 파일 이름, markdown = 뽑아낸 글 */
export function extractDocument(filename: string, bytes: Uint8Array): { title: string; markdown: string } {
  // 맥에서 올린 파일 이름은 자모가 풀려(NFD) 온다
  const name = filename.normalize("NFC").replace(/^.*[\\/]/, "");
  const dot = name.lastIndexOf(".");
  const read = dot < 0 ? undefined : (READERS as Record<string, (bytes: Uint8Array) => string>)[name.slice(dot).toLowerCase()];
  if (!read) throw new DocImportError("docx, hwp, hwpx, md, txt 파일만 올릴 수 있어요");

  let raw: string;
  try {
    raw = read(bytes);
  } catch (cause) {
    if (cause instanceof DocImportError) throw cause;
    throw new DocImportError("파일을 읽지 못했어요. 다른 형식으로 저장해 올려 주세요", { cause });
  }
  const markdown = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t ]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!markdown) throw new DocImportError("파일에서 글을 찾지 못했어요");
  return { title: name.slice(0, dot).trim().slice(0, KNOWLEDGE_TITLE_MAX_LEN), markdown };
}
