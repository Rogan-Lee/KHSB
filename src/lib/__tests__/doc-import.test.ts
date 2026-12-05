import { deflateRawSync } from "node:zlib";
import { utils as cfbUtils, write as writeCfb } from "cfb";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DocImportError, extractDocument, hwpSectionText } from "@/lib/doc-import";

// 워드
const wp = (text: string, pPr = "") => `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const wtc = (text: string) => `<w:tc><w:tcPr><w:tcW w:w="100"/></w:tcPr>${wp(text)}</w:tc>`;
const docx = (body: string) =>
  zipSync({ "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document><w:body>${body}</w:body></w:document>`) });

// 한글(hwpx)
const hp = (inner: string) => `<hp:p><hp:run>${inner}</hp:run></hp:p>`;
const htc = (text: string, col: number) =>
  `<hp:tc><hp:subList>${hp(`<hp:t>${text}</hp:t>`)}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="0"/></hp:tc>`;
const section = (body: string) => strToU8(`<?xml version="1.0" encoding="UTF-8"?><hs:sec>${body}</hs:sec>`);

// 한글(hwp) 레코드: 머리 4바이트 = tag(10비트) | level(10비트) | size(12비트), size 가 0xFFF 면 다음 4바이트가 진짜 크기
const units = (...parts: (number | string)[]) => parts.flatMap((p) => (typeof p === "string" ? [...p].map((ch) => ch.charCodeAt(0)) : [p]));
const record = (tag: number, codeUnits: number[], extended = false) => {
  const size = codeUnits.length * 2;
  const head = new DataView(new ArrayBuffer(extended ? 8 : 4));
  head.setUint32(0, (tag | (1 << 10) | ((extended ? 0xfff : size) << 20)) >>> 0, true);
  if (extended) head.setUint32(4, size, true);
  return [...new Uint8Array(head.buffer), ...codeUnits.flatMap((u) => [u & 0xff, u >> 8])];
};
const PARA_HEADER = 66;
const PARA_TEXT = 67;
const SECTION = new Uint8Array([
  ...record(PARA_HEADER, [0, 0]),
  // 표 개체(8칸, 안에 글자처럼 보이는 값이 있다) + 글 + 탭(8칸) + 글 + 줄 바꿈 + 글 + 문단 끝
  ...record(PARA_TEXT, units(11, 0x6c62, 0x7420, 0, 0, 0, 0, 11, "표 앞", 9, 0, 0, 0, 0, 0, 0, 9, "글", 10, "둘째 줄", 13)),
  ...record(68, [1, 2, 3]),
  ...record(PARA_HEADER, [0, 0]), // 글 없는 문단
  ...record(PARA_HEADER, [0, 0]),
  ...record(PARA_TEXT, units("긴 문단", 13), true),
]);
const hwp = (flags: number, body: Uint8Array) => {
  const header = Buffer.alloc(256);
  header.write("HWP Document File", "latin1");
  header.writeUInt32LE(flags, 36);
  const cfb = cfbUtils.cfb_new();
  cfbUtils.cfb_add(cfb, "/FileHeader", header);
  cfbUtils.cfb_add(cfb, "/BodyText/Section0", Buffer.from(body));
  return new Uint8Array(writeCfb(cfb, { type: "buffer" }));
};

describe("doc import", () => {
  it("docx: 제목·목록·표·엔티티를 문서 순서대로 마크다운으로 바꾼다", () => {
    const file = docx(
      wp("이용 안내", `<w:pStyle w:val="Heading1"/>`) +
        wp("도시락 &amp; 간식", `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>`) +
        `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>08:00</w:t><w:tab/><w:t>입실</w:t></w:r></w:p>` +
        `<w:tbl><w:tr>${wtc("항목")}${wtc("벌점")}</w:tr><w:tr>${wtc("지각<w:br/>무단|결석")}${wtc("1")}</w:tr></w:tbl>` +
        wp("끝"),
    );
    expect(extractDocument("5. 이용 규정.docx", file)).toEqual({
      title: "5. 이용 규정",
      markdown: ["# 이용 안내", "", "- 도시락 & 간식", "08:00 입실", "", "| 항목 | 벌점 |", "| --- | --- |", "| 지각 무단\\|결석 | 1 |", "", "끝"].join("\n"),
    });
  });

  it("hwpx: 섹션을 번호 순으로 읽고, 표의 칸 글은 표 안에만 한 번 낸다", () => {
    const table = `<hp:tbl><hp:tr>${htc("요일", 0)}${htc("시간", 1)}</hp:tr><hp:tr>${htc("평일", 0)}${htc("08:00<hp:lineBreak/>24:00", 1)}</hp:tr></hp:tbl>`;
    const file = zipSync({
      "Contents/section1.xml": section(hp("<hp:t>둘째 문단</hp:t>")),
      "Contents/section0.xml": section(hp("<hp:t>첫 문단</hp:t>") + hp(table)),
    });
    expect(extractDocument("교시표.hwpx", file).markdown).toBe(
      ["첫 문단", "", "| 요일 | 시간 |", "| --- | --- |", "| 평일 | 08:00 24:00 |", "", "둘째 문단"].join("\n"),
    );
  });

  it("md·txt: BOM 과 CRLF 를 걷어 내고, UTF-8 이 아니면 EUC-KR 로 읽는다", () => {
    const md = new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8("# 제목\r\n\r\n\r\n\r\n본문  \r\n")]);
    // 맥에서 올린 파일 이름은 자모가 풀려 온다
    expect(extractDocument("안내.md".normalize("NFD"), md)).toEqual({ title: "안내", markdown: "# 제목\n\n본문" });
    expect(extractDocument("메모.TXT", new Uint8Array([0xbe, 0xc8, 0xb3, 0xe7])).markdown).toBe("안녕");
  });

  it("hwp: 문단 글 레코드에서 8칸짜리 제어 문자와 늘어난 크기를 처리한다", () => {
    expect(hwpSectionText(SECTION)).toBe("표 앞 글\n둘째 줄\n\n긴 문단");
    expect(extractDocument("공지.hwp", hwp(0, SECTION)).markdown).toBe("표 앞 글\n둘째 줄\n\n긴 문단");
    expect(extractDocument("공지.hwp", hwp(1, deflateRawSync(SECTION))).markdown).toBe("표 앞 글\n둘째 줄\n\n긴 문단");
    expect(() => extractDocument("공지.hwp", hwp(0b10, SECTION))).toThrow("암호가 걸렸거나 배포용인");
  });

  it("못 읽는 파일은 사용자에게 보여 줄 말로 알린다", () => {
    expect(() => extractDocument("표.xlsx", new Uint8Array([1]))).toThrow(new DocImportError("docx, hwp, hwpx, md, txt 파일만 올릴 수 있어요"));
    expect(() => extractDocument("깨진 파일.docx", strToU8("zip 이 아님"))).toThrow("파일을 읽지 못했어요");
    expect(() => extractDocument("빈 문서.docx", docx(wp(" ")))).toThrow("파일에서 글을 찾지 못했어요");
    expect(() => extractDocument("깨진 파일.hwp", new Uint8Array(600))).toThrow(DocImportError);
  });
});
