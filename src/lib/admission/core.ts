// 입시 진단 — 순수 함수만 둔다 (표 읽기 · 대학 이름 맞추기 · 근거 자료 고르기 · 결과 읽기).
// 공개 입력 폼(클라이언트)도 이 파일을 쓴다. AI 지시문은 브라우저로 나가지 않게 prompt.ts 에 따로 둔다.
// DB·AI 호출은 src/lib/admission/run.ts 와 src/actions/admission.ts.

// ─────────────── 학생 입력 ───────────────

export const TRACKS = ["학종", "교과", "논술", "정시", "미정"] as const;
export type Track = (typeof TRACKS)[number];
export const SEMESTERS = ["1-1", "1-2", "2-1", "2-2", "3-1"] as const;
export const MOCK_SUBJECTS = ["국어", "수학", "영어", "탐구1", "탐구2"] as const;
export const TARGET_LABELS = ["1지망", "2지망", "3지망"] as const;

export type IntakeTarget = { university: string; department: string; track: Track | "" };

export type IntakeAnswers = {
  school: string;
  targets: IntakeTarget[]; // 항상 3칸 (1지망 대학만 필수)
  internal: Record<string, string>; // 학기 → 전 과목 평균 등급 ("2.3"). 빈 칸 = 아직 없음
  mockLabel: string; // 예: "9월 모의평가"
  mock: Record<string, string>; // 과목 → 등급
  career: string;
  activities: string; // 교과 활동 (세특·탐구·독서·동아리)
  concerns: string; // 상담에서 묻고 싶은 것
};

export function emptyAnswers(): IntakeAnswers {
  return {
    school: "",
    targets: TARGET_LABELS.map(() => ({ university: "", department: "", track: "" })),
    internal: Object.fromEntries(SEMESTERS.map((s) => [s, ""])),
    mockLabel: "",
    mock: Object.fromEntries(MOCK_SUBJECTS.map((s) => [s, ""])),
    career: "",
    activities: "",
    concerns: "",
  };
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** 등급 칸: 1~9 사이 숫자만 남긴다 ("2.35등급" → "2.35"). 아니면 빈 칸 */
export function cleanGrade(v: unknown): string {
  const n = toNumber(v);
  return n != null && n >= 1 && n <= 9 ? String(n) : "";
}

/** 공개 폼에서 온 값이라 모양·길이를 모두 다시 맞춘다 */
export function normalizeAnswers(raw: unknown): IntakeAnswers {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const targets = Array.isArray(r.targets) ? r.targets : [];
  const rec = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  return {
    school: text(r.school, 40),
    // 1·3지망만 적으면 3지망을 2지망으로 당긴다 — 진단서의 지망 번호가 화면마다 어긋나지 않게
    targets: TARGET_LABELS.map((_, i): IntakeTarget => {
      const t = rec(targets[i]);
      const track = (TRACKS as readonly string[]).includes(t.track as string) ? (t.track as Track) : "";
      return { university: text(t.university, 40), department: text(t.department, 40), track };
    }).sort((x, y) => Number(!x.university) - Number(!y.university)),
    internal: Object.fromEntries(SEMESTERS.map((s) => [s, cleanGrade(rec(r.internal)[s])])),
    mockLabel: text(r.mockLabel, 30),
    mock: Object.fromEntries(MOCK_SUBJECTS.map((s) => [s, cleanGrade(rec(r.mock)[s])])),
    career: text(r.career, 200),
    activities: text(r.activities, 2000),
    concerns: text(r.concerns, 1000),
  };
}

export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = v.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** 적어 낸 학기들의 내신 평균 등급 */
export function internalAverage(answers: IntakeAnswers): number | null {
  const values = SEMESTERS.map((s) => toNumber(answers.internal[s])).filter((n): n is number => n != null);
  return values.length ? round2(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

// ─────────────── 표 자료 읽기 ───────────────

/** 엑셀에서 복사한 표(탭 구분)나 CSV 를 줄·칸으로 나눈다. 따옴표 안의 줄바꿈·구분자는 칸 내용으로 둔다 */
export function parseTable(input: string): string[][] {
  const delim = input.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const clean = rows
    .map((r) => r.map((c) => c.replace(/\s+/g, " ").trim()))
    .filter((r) => r.some((c) => c !== ""));
  const width = Math.max(0, ...clean.map((r) => r.length));
  return clean.map((r) => [...r, ...Array(width - r.length).fill("")]);
}

/** 열 번호. gradeCut = 학생 내신 평균과 견줄 등급 기준 열 (예: 70% 컷) */
export type ColumnMap = { university: number; department: number | null; track: number | null; gradeCut: number | null };
export type MaterialColumns = { headers: string[]; map: ColumnMap };

/** 머리글 이름으로 열을 짐작한다. 원장님이 화면에서 고칠 수 있어 틀려도 된다 */
export function guessColumns(headers: string[]): ColumnMap {
  const find = (re: RegExp, skip: (number | null)[] = []) => {
    const i = headers.findIndex((h, idx) => re.test(h.replace(/\s/g, "")) && !skip.includes(idx));
    return i < 0 ? null : i;
  };
  const department = find(/모집단위|학과|학부|전공/);
  const track = find(/전형/);
  const university = find(/대학|학교/, [department]) ?? 0;
  // "50% 컷"과 "70% 컷"이 같이 있으면 70% 쪽을 고른다
  const taken = [university, department, track];
  const gradeCut = find(/70/, taken) ?? find(/컷|cut/i, taken) ?? find(/등급|내신/, taken);
  return { university, department, track, gradeCut };
}

/** 엑셀에서 합쳐진 칸은 첫 줄에만 값이 온다 — 대학·전형 열의 빈 칸을 윗줄 값으로 채운다 */
export function fillDown(rows: string[][], map: ColumnMap): string[][] {
  const cols = [map.university, map.track].filter((c): c is number => c != null);
  const last: Record<number, string> = {};
  return rows.map((r) => {
    const out = [...r];
    for (const c of cols) {
      if (out[c]) last[c] = out[c];
      else if (last[c]) out[c] = last[c];
    }
    return out;
  });
}

// ─────────────── 이름 맞추기 ───────────────

const UNIV_ALIAS: Record<string, string> = {
  설대: "서울대", 연대: "연세대", 고대: "고려대", 성대: "성균관대", 이대: "이화여대", 중대: "중앙대",
  외대: "한국외국어대", 한국외대: "한국외국어대", 시립대: "서울시립대", 건대: "건국대", 동대: "동국대",
  홍대: "홍익대", 숙대: "숙명여대", 단대: "단국대", 과기대: "서울과학기술대", 서울과기대: "서울과학기술대",
  카이스트: "한국과학기술원", KAIST: "한국과학기술원", 포스텍: "포항공과대", 포항공대: "포항공과대", POSTECH: "포항공과대",
};

// ponytail: 괄호 안(캠퍼스)은 버려서 "연세대(미래)"와 "연세대"가 같은 키가 된다 — 본캠·분캠 줄이 같이 잡히고,
// 원장님이 근거 표의 원문으로 구분한다. 분캠 자료가 많아지면 캠퍼스를 키에 넣을 것.
/** 대학 이름을 견줄 수 있게 정리한다 (서울대학교·서울 대 → 서울대) */
export function univKey(name: string): string {
  const s = name.replace(/\(.*?\)|\[.*?\]/g, "").replace(/\s+/g, "").replace(/대학교/g, "대").toUpperCase();
  return UNIV_ALIAS[s] ?? s;
}

const deptKey = (s: string) =>
  s.replace(/\(.*?\)|\[.*?\]/g, "").replace(/\s+/g, "").replace(/(학과|학부|전공|계열|과)$/, "");

export function departmentMatches(rowDept: string | null, target: string): boolean {
  const a = deptKey(rowDept ?? "");
  const b = deptKey(target);
  if (!a || !b) return false;
  if (a === b) return true;
  // 한 글자 키(법·약)는 다른 학과 이름에 섞여 들어가 정확히 같을 때만 맞는 것으로 본다
  return a.length > 1 && b.length > 1 && (a.includes(b) || b.includes(a));
}

const TRACK_WORDS: Record<Exclude<Track, "미정">, RegExp> = {
  학종: /학생부종합|학종|종합/,
  교과: /교과|학교장|지역균형|추천/,
  논술: /논술/,
  정시: /정시|수능|[가나다]군/,
};

export function trackMatches(rowTrack: string | null, target: Track | ""): boolean {
  if (!target || target === "미정" || !rowTrack) return true;
  return TRACK_WORDS[target].test(rowTrack.replace(/\s/g, ""));
}

// ─────────────── 근거 자료 고르기 ───────────────

export type MaterialMeta = { id: string; title: string; year: number | null; columns: MaterialColumns };
export type RowRecord = { materialId: string; univKey: string; department: string | null; track: string | null; cells: string[] };
export type DocRecord = { id: string; title: string; body: string; alwaysUse: boolean };

export type EvidenceTable = {
  materialId: string;
  title: string;
  year: number | null;
  headers: string[];
  gradeCut: number | null; // 등급 기준 열 번호
  /** gap = 학생 내신 평균 − 자료의 등급 기준. 음수면 학생이 기준보다 앞선다 */
  rows: { cells: string[]; gap: number | null }[];
};

export type Evidence = {
  internalAvg: number | null;
  targets: { target: IntakeTarget; exactDepartment: boolean; tables: EvidenceTable[] }[];
  docs: { materialId: string; title: string; excerpt: string }[];
};

const ROWS_PER_TARGET = 12;
const DOC_CHARS = 3000;
const ALWAYS_DOC_CHARS = 6000;

/** 글 자료에서 대학·학과 이름이 나온 곳 앞뒤만 잘라 낸다 */
export function excerptDoc(body: string, needles: string[], cap = DOC_CHARS): string {
  const spans: [number, number][] = [];
  for (const needle of needles) {
    if (needle.length < 2) continue;
    for (let at = body.indexOf(needle); at >= 0; at = body.indexOf(needle, at + needle.length)) {
      spans.push([Math.max(0, at - 200), Math.min(body.length, at + 600)]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push([...s]);
  }
  let out = "";
  for (const [from, to] of merged) {
    if (out.length >= cap) break;
    out += (out ? "\n…\n" : "") + body.slice(from, to).trim();
  }
  return out.slice(0, cap);
}

export function buildEvidence(
  answers: IntakeAnswers,
  materials: MaterialMeta[],
  rows: RowRecord[],
  docs: DocRecord[],
): Evidence {
  const internalAvg = internalAverage(answers);
  const targets = answers.targets
    .filter((t) => t.university)
    .map((target) => {
      const key = univKey(target.university);
      const ofUniv = rows.filter((r) => r.univKey === key);
      const ofTrack = ofUniv.filter((r) => trackMatches(r.track, target.track));
      const pool = ofTrack.length ? ofTrack : ofUniv;
      const ofDept = target.department ? pool.filter((r) => departmentMatches(r.department, target.department)) : [];
      const picked = (ofDept.length ? ofDept : pool).slice(0, ROWS_PER_TARGET);
      const tables: EvidenceTable[] = [];
      for (const m of materials) {
        const mine = picked.filter((r) => r.materialId === m.id);
        if (!mine.length) continue;
        const cut = m.columns.map.gradeCut;
        tables.push({
          materialId: m.id,
          title: m.title,
          year: m.year,
          headers: m.columns.headers,
          gradeCut: cut,
          rows: mine.map((r) => {
            const value = cut == null ? null : toNumber(r.cells[cut]);
            // 정시는 내신 등급으로 견주지 않는다
            const comparable = internalAvg != null && value != null && target.track !== "정시";
            return { cells: r.cells, gap: comparable ? round2(internalAvg - value) : null };
          }),
        });
      }
      return { target, exactDepartment: ofDept.length > 0, tables };
    });

  const needles = answers.targets
    .filter((t) => t.university)
    .flatMap((t) => [univKey(t.university), t.university, deptKey(t.department)]);
  const excerpts = docs
    .map((d) => ({
      materialId: d.id,
      title: d.title,
      excerpt: d.alwaysUse ? d.body.slice(0, ALWAYS_DOC_CHARS) : excerptDoc(d.body, needles),
    }))
    .filter((d) => d.excerpt);
  return { internalAvg, targets, docs: excerpts };
}

/** 표로 보여 줄 때 쓰는 차이 설명 */
export function gapLabel(gap: number | null): string {
  if (gap == null) return "";
  if (gap === 0) return "기준과 같음";
  return gap < 0 ? `${Math.abs(gap)}등급 앞섬` : `${gap}등급 모자람`;
}

// ─────────────── 진단서 ───────────────

export const LEVELS = ["안정", "적정", "소신", "상향", "자료 없음"] as const;
export type Level = (typeof LEVELS)[number];

export type DiagnosisReport = {
  summary: string; // 종합 의견
  targets: { university: string; department: string; track: string; level: Level; basis: string }[];
  strategy: string; // 전형 전략
  activities: string; // 교과 활동 진단·보완할 점
  questions: string; // 상담 때 확인할 것 — 내부용, 학부모 공유 화면엔 나가지 않는다
};

/** AI 가 낸 JSON 을 진단서 모양으로 맞춘다. 지망 칸은 학생이 적은 것을 그대로 쓰고 AI 값은 판단·근거만 받는다 */
export function parseReport(raw: string, evidence: Evidence): DiagnosisReport {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
  } catch {
    // 아래에서 빈 진단서로 채운다 — 원장님이 직접 쓰거나 다시 만들 수 있다
  }
  const list = Array.isArray(data.targets) ? data.targets : [];
  const str = (v: unknown) => (Array.isArray(v) ? v.join("\n") : typeof v === "string" ? v : "").trim();
  return {
    summary: str(data.summary),
    targets: evidence.targets.map((t, i) => {
      const ai = (list[i] && typeof list[i] === "object" ? list[i] : {}) as Record<string, unknown>;
      const hasData = t.tables.length > 0;
      const level = (LEVELS as readonly string[]).includes(ai.level as string) ? (ai.level as Level) : "자료 없음";
      return {
        university: t.target.university,
        department: t.target.department,
        track: t.target.track,
        // 표 자료가 없는데 AI 가 판단을 적어 낸 경우는 받지 않는다
        level: hasData ? level : "자료 없음",
        basis: hasData ? str(ai.basis) : "보유 자료에 없음",
      };
    }),
    strategy: str(data.strategy),
    activities: str(data.activities),
    questions: str(data.questions),
  };
}

/** 원장님이 고친 진단서를 저장하기 전에 모양·길이를 맞춘다 */
export function normalizeReport(raw: unknown): DiagnosisReport {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(r.targets) ? r.targets.slice(0, TARGET_LABELS.length) : [];
  return {
    summary: text(r.summary, 3000),
    targets: list.map((item) => {
      const t = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        university: text(t.university, 40),
        department: text(t.department, 40),
        track: text(t.track, 10),
        level: (LEVELS as readonly string[]).includes(t.level as string) ? (t.level as Level) : "자료 없음",
        basis: text(t.basis, 2000),
      };
    }),
    strategy: text(r.strategy, 3000),
    activities: text(r.activities, 3000),
    questions: text(r.questions, 3000),
  };
}
