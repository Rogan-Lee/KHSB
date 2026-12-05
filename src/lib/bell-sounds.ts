// 교시 종소리 음원 — 음원 파일 없이 전부 여기서 만든다(합성). 저작권 걱정이 없다:
//  · 소리(음색)는 이 코드가 계산한 파형이고,
//  · 가락은 직접 지은 짧은 동기이거나 저작권이 끝난 곡의 한 대목이다: 웨스트민스터 차임 1793, 베토벤 1810·1824,
//    파헬벨 1680년경, 브람스 1868, 그리그 1875, 작은 별(프랑스 민요 1761), 페촐트의 미뉴에트 1725년경,
//    그린슬리브스(영국 민요 16세기), 사티 1888, 모차르트 1788. 지은이가 죽은 지 70년이 넘지 않은 곡은 넣지 않는다
//    (예: '학교종이 땡땡땡'은 아직 보호 기간이다).
// 브라우저(이 화면에서 울리기)와 서버(PC 프로그램이 받아 가는 WAV)가 같은 함수를 쓴다 → 어디서 들어도 같은 소리.
// 순수 함수만 둔다(의존성 없음).

export const BELL_SAMPLE_RATE = 22_050; // 종소리 대역(4kHz 아래)에는 충분하고 파일이 작다
/** 종 앞에 붙이는 들리지 않는 낮은 소리의 길이(초) — 블루투스 스피커가 깨어날 시간 */
export const BELL_PREROLL_SECONDS = 2;
const HUM_HZ = 30;
/** 소리를 바꾸면 올린다 — PC 프로그램이 받아 둔 WAV 를 다시 받게 된다 */
export const BELL_SOUNDS_VERSION = 2;
/** 종 하나를 이어서 울리는 횟수의 한도. 가장 긴 음원(약 14초)을 다 채워도 1분쯤이다 */
export const BELL_REPEAT_MAX = 5;

/** 반복 횟수를 1~BELL_REPEAT_MAX 의 정수로 맞춘다(이상한 값은 1) */
export function cleanBellRepeat(value: unknown): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(1, Math.min(BELL_REPEAT_MAX, n)) : 1;
}

export type BellKind = "start" | "end";

/** 배음 하나: [기본음의 몇 배, 크기, 이 배음이 사라지는 빠르기(1 = 음 길이에 맞춤, 클수록 빨리)] */
type Partial = [ratio: number, gain: number, fade?: number];

type Timbre = {
  /** 소리가 차오르는 시간(초) — 길수록 부드럽게 시작한다 */
  attack: number;
  partials: Partial[];
  /** 기본음을 아주 조금 어긋나게 한 번 더 겹친다(Hz) — 종·싱잉볼의 울렁이는 느낌 */
  beat?: number;
  /** 크기를 느리게 흔든다 — 비브라폰 느낌 */
  tremolo?: { hz: number; depth: number };
};

/** 음 하나: [음이름, 시작(초), 길이(초), 크기(기본 1)] */
type Note = [pitch: string, at: number, length: number, gain?: number];

export type BellSound = {
  id: string;
  name: string;
  /** 고르는 화면에 보이는 한 줄 설명 */
  description: string;
  timbre: Timbre;
  start: Note[];
  end: Note[];
};

// ─── 음색 ────────────────────────────────────────────────────────────
// 부드럽게 들리도록: 배음을 적게·작게 두고, 높은 배음일수록 빨리 사라지게 한다.

const CHIME: Timbre = { attack: 0.01, partials: [[1, 1], [2, 0.36, 1.4], [3, 0.13, 2]] };
const SOFT: Timbre = { attack: 0.03, partials: [[1, 1], [2, 0.1, 1.6]] };
const BELL: Timbre = { attack: 0.012, partials: [[1, 1], [2, 0.3, 1.3], [3, 0.1, 2], [4.2, 0.04, 3]], beat: 0.7 };
const VIBRA: Timbre = { attack: 0.015, partials: [[1, 1], [4, 0.09, 2.5]], tremolo: { hz: 5, depth: 0.22 } };
const MARIMBA: Timbre = { attack: 0.004, partials: [[1, 1], [4, 0.2, 3], [10, 0.03, 8]] };
const MUSIC_BOX: Timbre = { attack: 0.003, partials: [[1, 1], [2, 0.12, 1.5], [5.4, 0.04, 4]] };
const BOWL: Timbre = { attack: 0.06, partials: [[1, 1], [2.71, 0.22, 1.6], [5.15, 0.06, 3]], beat: 1.1 };
const HARP: Timbre = { attack: 0.004, partials: [[1, 1], [2, 0.32, 1.5], [3, 0.14, 2.2], [4, 0.06, 3]] };
const FLUTE: Timbre = { attack: 0.05, partials: [[1, 1], [2, 0.07, 1.2], [3, 0.03, 1.5]] };
const KALIMBA: Timbre = { attack: 0.004, partials: [[1, 1], [2, 0.06, 2], [6.27, 0.07, 6]] };
const WIND: Timbre = { attack: 0.005, partials: [[1, 1], [2.76, 0.14, 3]], beat: 0.5 };
const PIANO: Timbre = { attack: 0.006, partials: [[1, 1], [2, 0.42, 1.3], [3, 0.18, 1.8], [4, 0.09, 2.4], [5, 0.04, 3]] };

// ─── 가락을 적는 법 ───────────────────────────────────────────────────

/**
 * 가락을 글로 적는다. 음이름을 띄어 쓰고 한 칸이 unit 초다.
 *  · "-" 는 한 칸 쉬기(앞 음이 그동안 울린다), "|" 는 읽기 좋으라고 넣는 마디 줄(칸을 차지하지 않는다)
 *  · "G4*2" 는 그 음만 기본 길이의 2배로 울린다
 *  · 맨 끝 음은 lastLength 초 동안 울린다
 */
function seq(score: string, unit: number, length: number, lastLength = length * 1.7): Note[] {
  const notes: Note[] = [];
  score
    .split(/\s+/)
    .filter((token) => token && token !== "|")
    .forEach((token, i) => {
      if (token === "-") return;
      const [pitch, times] = token.split("*");
      notes.push([pitch, i * unit, length * (times ? Number(times) : 1)]);
    });
  if (notes.length) notes[notes.length - 1][2] = lastLength;
  return notes;
}

/** 음들을 by 초 뒤로 민다. gain 을 주면 그만큼 작게 */
function after(by: number, notes: Note[], gain = 1): Note[] {
  return notes.map(([pitch, at, length, g = 1]): Note => [pitch, at + by, length, g * gain]);
}

/** 마디 여럿을 every 초 간격으로 잇는다. 마디의 끝 음은 조금 더, 맨 끝 음은 lastLength 초 동안 울린다 */
function phrases(parts: string[], every: number, unit: number, length: number, lastLength: number): Note[] {
  return parts.flatMap((part, i) => after(i * every, seq(part, unit, length, i === parts.length - 1 ? lastLength : length * 1.3)));
}

/** 피아노: 마디마다 낮은 화음을 깔고 그 위에 음 넷을 차례로 얹는다 */
function pianoBars(bars: [bass: string, top: string][]): Note[] {
  return bars.flatMap(([bass, top], i) =>
    after(i * 2.3, [
      ...bass.split(" ").map((pitch): Note => [pitch, 0, 3.2, 0.55]),
      ...after(0.15, seq(top, 0.5, 1.5, i === bars.length - 1 ? 3.0 : 1.5)),
    ]),
  );
}

// ─── 음원 ────────────────────────────────────────────────────────────
// 한 번 울리는 길이는 7~14초. 더 길게 울리려면 반복 횟수를 올린다.

const CHIMES: BellSound[] = [
  {
    id: "school",
    name: "학교 종",
    description: "딩동댕동, 댕동딩동. 가장 익숙한 학교 종 가락이에요.",
    timbre: CHIME,
    start: phrases(["E5 C5 D5 G4", "G4 D5 E5 C5"], 3.4, 0.62, 1.6, 2.6),
    end: phrases(["C5 E5 D5 G4", "C5 D5 E5 C5"], 3.4, 0.62, 1.6, 2.6),
  },
  {
    id: "soft",
    name: "부드러운 차임",
    description: "맑은 음이 천천히 올라가요. 끝종은 내려와요.",
    timbre: SOFT,
    start: phrases(["C5 E5 G5 C6", "B4 D5 G5 B5", "C5 E5 G5 C6"], 3.0, 0.5, 1.6, 2.8),
    end: phrases(["C6 G5 E5 C5", "B5 G5 D5 B4", "C6 G5 E5 C5"], 3.0, 0.5, 1.6, 2.8),
  },
  {
    id: "dingdong",
    name: "딩동",
    description: "딩동, 두 음을 세 번. 끝종은 세 음으로 내려와요.",
    timbre: BELL,
    start: phrases(["E5 C5", "E5 C5", "E5 C5"], 3.0, 0.8, 1.9, 3.0),
    end: phrases(["G5 E5 C5", "G5 E5 C5"], 3.4, 0.7, 1.8, 3.0),
  },
  {
    id: "announce",
    name: "안내 차임",
    description: "안내 방송 앞에 나오는 것 같은 은은한 차임이에요.",
    timbre: VIBRA,
    start: phrases(["G4 C5 E5 G5", "A4 C5 F5 A5", "G4 C5 E5 G5"], 3.0, 0.48, 1.7, 3.0),
    end: phrases(["G5 E5 C5 G4", "A5 F5 C5 A4", "G5 E5 D5 C5"], 3.0, 0.48, 1.7, 3.0),
  },
  {
    id: "marimba",
    name: "마림바",
    description: "나무 건반의 따뜻하고 통통 튀는 소리예요.",
    timbre: MARIMBA,
    start: phrases(["C5 E5 G5 E5 C6", "A4 C5 F5 C5 A5", "G4 B4 D5 B4 G5", "C5 E5 G5 E5 C6"], 1.6, 0.2, 0.7, 1.6),
    end: phrases(["C6 G5 E5 G5 C5", "A5 F5 C5 F5 A4", "G5 D5 B4 D5 G4", "C6 G5 E5 G5 C5"], 1.6, 0.2, 0.7, 1.6),
  },
  {
    id: "musicbox",
    name: "오르골",
    description: "작고 높은 오르골 소리로 조용히 알려요.",
    timbre: MUSIC_BOX,
    start: phrases(["G5 C6 E6 G6 E6 C6", "A5 C6 F6 A6 F6 C6", "G5 B5 D6 G6 D6 B5", "G5 C6 E6 G6 E6 C6"], 1.9, 0.24, 1.0, 2.2),
    end: phrases(["E6 C6 G5 E5 C5", "F6 C6 A5 F5 C5", "D6 B5 G5 D5 B4", "E6 C6 G5 E5 C5"], 2.0, 0.26, 1.1, 2.4),
  },
  {
    id: "bowl",
    name: "싱잉볼",
    description: "낮고 길게 울리는 종을 두 번. 끝종은 세 번 울려요.",
    timbre: BOWL,
    start: [
      ["F4", 0, 6],
      ["F4", 4, 7],
    ],
    end: [
      ["F4", 0, 6],
      ["F4", 3.6, 6],
      ["F4", 7.2, 7],
    ],
  },
  {
    id: "harp",
    name: "하프",
    description: "줄을 쓸어 올리는 하프 소리예요. 끝종은 쓸어 내려요.",
    timbre: HARP,
    start: phrases(["C4 E4 G4 C5 E5 G5 C6", "C4 F4 A4 C5 F5 A5 C6", "B3 D4 G4 B4 D5 G5 B5", "C4 E4 G4 C5 E5 G5 C6"], 2.0, 0.11, 1.6, 2.8),
    end: phrases(["C6 G5 E5 C5 G4 E4 C4", "C6 A5 F5 C5 A4 F4 C4", "B5 G5 D5 B4 G4 D4 B3", "C6 G5 E5 C5 G4 E4 C4"], 2.0, 0.11, 1.6, 2.8),
  },
  {
    id: "kalimba",
    name: "칼림바",
    description: "엄지로 튕기는 작은 건반 소리. 맑고 가벼워요.",
    timbre: KALIMBA,
    start: phrases(["G4 C5 D5 E5 G5 C6", "A4 C5 D5 E5 A5 G5", "G4 C5 D5 E5 G5 C6"], 2.2, 0.22, 0.9, 2.0),
    end: phrases(["C6 G5 E5 D5 C5 G4", "C6 A5 E5 D5 C5 A4", "G5 E5 D5 C5 G4 C5"], 2.3, 0.24, 0.9, 2.2),
  },
  {
    id: "windchime",
    name: "풍경",
    description: "바람에 흔들리는 풍경처럼 높은 음이 드문드문 울려요.",
    timbre: WIND,
    start: [
      ["E6", 0, 2.4, 0.8],
      ["A5", 0.38, 2.4, 0.7],
      ["C6", 0.66, 2.6],
      ["G5", 1.12, 2.6, 0.8],
      ["D6", 1.42, 2.8, 0.7],
      ["A5", 2.0, 2.6, 0.8],
      ["E6", 2.75, 2.4, 0.7],
      ["C6", 3.1, 2.6, 0.8],
      ["G5", 3.62, 2.6, 0.7],
      ["A5", 4.15, 2.6],
      ["D6", 4.5, 2.6, 0.6],
      ["E5", 5.2, 2.8, 0.8],
      ["C6", 5.95, 2.8, 0.7],
      ["A5", 6.7, 3.4, 0.9],
    ],
    end: [
      ["D6", 0, 2.4, 0.8],
      ["C6", 0.34, 2.4, 0.7],
      ["A5", 0.74, 2.6],
      ["E6", 1.1, 2.6, 0.6],
      ["G5", 1.5, 2.8, 0.8],
      ["C6", 2.15, 2.6, 0.7],
      ["A5", 2.8, 2.6, 0.8],
      ["D6", 3.2, 2.4, 0.6],
      ["G5", 3.75, 2.6, 0.8],
      ["E5", 4.4, 2.8, 0.8],
      ["A5", 5.0, 2.6, 0.6],
      ["G5", 5.7, 2.8, 0.8],
      ["C5", 6.5, 3.6, 0.9],
    ],
  },
  {
    id: "piano",
    name: "피아노",
    description: "낮은 화음 위로 음 넷이 차례로 올라가요. 끝종은 내려와요.",
    timbre: PIANO,
    start: pianoBars([
      ["C4 G4", "C5 D5 E5 G5"],
      ["F3 C4", "A4 C5 F5 A5"],
      ["C4 G4", "C5 E5 G5 C6"],
    ]),
    end: pianoBars([
      ["C4 G4", "G5 E5 D5 C5"],
      ["F3 C4", "A5 F5 C5 A4"],
      ["C4 G4", "G5 E5 D5 C5"],
    ]),
  },
];

// 캐논의 두 성부 — 둘째 줄이 첫째 줄을 3도 아래에서 따라간다
const CANON_TOP = "F#5 E5 D5 C#5 B4 A4 B4 C#5";
const CANON_LOW = "D5 C#5 B4 A4 G4 F#4 G4 E4";
// 모차르트 피아노 소나타 16번(K.545) 첫 네 마디. 한 칸 = 16분음표
const MOZART_1 = "C5*1.6 - - - - - - - E5 - - - G5 - - - | B4*1.4 - - - - - C5 D5 C5 - - - - - - -";
const MOZART_2 = "A5*1.6 - - - - - - - G5 - - - C6 - - - | G5 - - - F5 - E5 F5 E5 - - - - - - -";

// 저작권이 끝난 곡의 한 대목
const MELODIES: BellSound[] = [
  {
    id: "elise",
    name: "엘리제를 위하여",
    description: "베토벤의 익숙한 첫머리를 오르골 소리로.",
    timbre: MUSIC_BOX,
    start: seq("E5 D#5 E5 D#5 E5 B4 D5 C5 A4*1.5 - - C4 E4 A4 B4*1.5 - - E4 G#4 B4 C5", 0.27, 0.9, 2.4),
    end: seq("E5 D#5 E5 D#5 E5 B4 D5 C5 A4*1.5 - - C4 E4 A4 B4*1.5 - - E4 C5 B4 A4", 0.27, 0.9, 2.6),
  },
  {
    id: "canon",
    name: "캐논",
    description: "파헬벨의 캐논. 한 줄로 시작해 두 줄이 겹쳐요.",
    timbre: SOFT,
    start: [
      ...seq(CANON_TOP, 0.6, 1.5, 1.5),
      ...after(4.8, seq(`${CANON_TOP} D5`, 0.6, 1.5, 2.8)),
      ...after(4.8, seq(`${CANON_LOW} F#4`, 0.6, 1.5, 2.8), 0.7),
    ],
    end: [...seq(`${CANON_TOP} D5`, 0.6, 1.5, 3.0), ...after(0, seq(`${CANON_LOW} F#4`, 0.6, 1.5, 3.0), 0.7)],
  },
  {
    id: "morning",
    name: "아침",
    description: "그리그의 '아침' 첫머리를 플루트 같은 소리로.",
    timbre: FLUTE,
    start: seq(
      "G5 - E5 - D5 - C5 - D5 - E5 - | G5 - E5 - D5 - C5 - D5 E5 G5 E5 | G5 - A5 - E5 - A5 - G5 - E5 - | D5 - C5",
      0.16,
      0.55,
      2.2,
    ),
    end: seq("G5 - E5 - D5 - C5 - D5 - E5 - | G5 - A5 - E5 - A5 - G5 - E5 - | D5 - C5", 0.19, 0.6, 2.6),
  },
  {
    id: "lullaby",
    name: "자장가",
    description: "브람스의 자장가. 쉬는 시간과 마칠 때 어울려요.",
    timbre: MUSIC_BOX,
    start: seq("E5 E5 | G5*1.6 - - E5 E5*1.3 - | G5*2 - - - E5 G5 | C6*1.3 - B5*1.6 - - A5 | A5*1.3 - G5", 0.3, 0.7, 2.6),
    end: seq("D5 E5 | F5*1.3 - D5*1.3 - D5 E5 | F5*2 - - - D5 F5 | B5 A5 G5*1.3 - B5*1.3 - | C6", 0.3, 0.7, 2.8),
  },
  {
    id: "ode",
    name: "환희의 송가",
    description: "베토벤 교향곡 9번의 가락. 밝고 또렷해요.",
    timbre: VIBRA,
    start: seq("E5 - E5 - F5 - G5 - | G5 - F5 - E5 - D5 - | C5 - C5 - D5 - E5 - | E5*1.4 - - D5 D5", 0.21, 0.6, 2.2),
    end: seq("E5 - E5 - F5 - G5 - | G5 - F5 - E5 - D5 - | C5 - C5 - D5 - E5 - | D5*1.4 - - C5 C5", 0.21, 0.6, 2.6),
  },
  {
    id: "twinkle",
    name: "작은 별",
    description: "누구나 아는 '반짝반짝 작은 별' 가락이에요.",
    timbre: CHIME,
    start: seq("C5 C5 G5 G5 A5 A5 G5*1.5 - | F5 F5 E5 E5 D5 D5 C5", 0.36, 0.8, 2.4),
    end: seq("G5 G5 F5 F5 E5 E5 D5*1.5 - | F5 F5 E5 E5 D5 D5 C5", 0.36, 0.8, 2.6),
  },
  {
    id: "minuet",
    name: "미뉴에트",
    description: "바흐의 음악 수첩에 실린 사장조 미뉴에트. 단정하고 가벼워요.",
    timbre: HARP,
    start: seq("D5 - G4 A4 B4 C5 | D5 - G4 - G4 - | E5 - C5 D5 E5 F#5 | G5 - G4 - G4", 0.24, 0.6, 2.2),
    end: seq("C5 - D5 C5 B4 A4 | B4 - C5 B4 A4 G4 | A4 - B4 A4 G4 F#4 | G4", 0.24, 0.6, 2.8),
  },
  {
    id: "greensleeves",
    name: "그린슬리브스",
    description: "영국의 옛 민요. 차분하고 조금 쓸쓸한 가락이에요.",
    timbre: FLUTE,
    start: seq(
      "A4 - | C5 - - - D5 - E5 - - F5 E5 - | D5 - - - B4 - G4 - - A4 B4 - | C5 - - - A4 - A4 - - G#4 A4 - | B4 - - - G#4 - E4",
      0.13,
      0.7,
      2.6,
    ),
    end: seq(
      "A4 - | C5 - - - D5 - E5 - - F5 E5 - | D5 - - - B4 - G4 - - A4 B4 - | C5 - - B4 A4 - G#4 - - F#4 G#4 - | A4",
      0.13,
      0.7,
      3.0,
    ),
  },
  {
    id: "gymnopedie",
    name: "짐노페디",
    description: "사티의 짐노페디 1번. 느리고 조용해요.",
    timbre: SOFT,
    start: seq("F#5 A5 | G5 F#5 C#5 | B4 C#5 D5 | A4*2 - - | F#4", 0.6, 1.2, 3.4),
    end: seq("B4 C#5 D5 | A4*2 - - | C#5*2 - - | F#5*2 - - | E5", 0.6, 1.2, 3.6),
  },
  {
    id: "mozart",
    name: "모차르트 소나타",
    description: "모차르트 피아노 소나타 16번의 첫머리. 산뜻해요.",
    timbre: PIANO,
    start: seq(`${MOZART_1} | ${MOZART_2}`, 0.105, 0.7, 2.4),
    end: seq(`${MOZART_2} | ${MOZART_1}`, 0.105, 0.7, 2.4),
  },
];

/** 고르는 화면에서 묶어 보여 주는 단위 */
export const BELL_SOUND_GROUPS: { name: string; sounds: BellSound[] }[] = [
  { name: "종·차임", sounds: CHIMES },
  { name: "클래식 가락", sounds: MELODIES },
];

export const BELL_SOUNDS: BellSound[] = [...CHIMES, ...MELODIES];

export const DEFAULT_BELL_SOUND = "school";

export function bellSound(id: string | null | undefined): BellSound {
  return BELL_SOUNDS.find((s) => s.id === id) ?? BELL_SOUNDS[0];
}

export const isBellSoundId = (id: unknown): id is string => typeof id === "string" && BELL_SOUNDS.some((s) => s.id === id);

// ─── 소리 만들기 ──────────────────────────────────────────────────────

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "F#5" → Hz (A4 = 440) */
export function pitchHz(name: string): number {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name);
  if (!m) throw new Error(`음이름이 올바르지 않습니다: ${name}`);
  const midi = (Number(m[3]) + 1) * 12 + SEMITONES[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  return 440 * 2 ** ((midi - 69) / 12);
}

/** 모든 음원의 가장 큰 소리를 이 값에 맞춘다 → 음원을 바꿔도 크기가 비슷하다 */
const PEAK = 0.8;

/**
 * 가락을 repeat 번 잇는다. 다음 번은 맨 끝 음이 잦아들 즈음(끝 음 길이의 60%)에 시작한다 —
 * 끝 음의 여운과 살짝 겹쳐서 끊긴 느낌이 없다.
 */
function repeated(once: Note[], repeat: number): Note[] {
  if (repeat <= 1) return once;
  const last = once.reduce((a, b) => (b[1] >= a[1] ? b : a));
  const every = last[1] + Math.max(1.2, last[2] * 0.6);
  return Array.from({ length: repeat }, (_, i) => after(i * every, once)).flat();
}

function renderMelody(sound: BellSound, kind: BellKind, repeat: number): Float32Array {
  const notes = repeated(sound[kind], repeat);
  const { attack, partials, beat, tremolo } = sound.timbre;
  const total = Math.max(...notes.map(([, at, length]) => at + length)) + 0.05;
  const out = new Float32Array(Math.ceil(total * BELL_SAMPLE_RATE));
  for (const [pitch, at, length, gain = 1] of notes) {
    const f = pitchHz(pitch);
    const from = Math.floor(at * BELL_SAMPLE_RATE);
    const count = Math.floor(length * BELL_SAMPLE_RATE);
    // 배음마다 -60dB 까지 줄어드는 곡선. 높은 배음은 더 빨리 사라진다.
    // 표본마다 같은 비율을 곱해 간다(exp 를 표본마다 부르지 않아 긴 종도 금방 만든다)
    const envs = partials.map(([, level]) => level);
    const decays = partials.map(([, , fade = 1]) => Math.exp((-6.9 * fade) / (length * BELL_SAMPLE_RATE)));
    for (let i = 0; i < count && from + i < out.length; i++) {
      const t = i / BELL_SAMPLE_RATE;
      let v = 0;
      for (let p = 0; p < partials.length; p++) {
        const ratio = partials[p][0];
        v += envs[p] * Math.sin(2 * Math.PI * f * ratio * t);
        if (beat && ratio === 1) v += 0.5 * envs[p] * Math.sin(2 * Math.PI * (f + beat) * t);
        envs[p] *= decays[p];
      }
      // 딱 하고 튀지 않게 차오르고, 끝은 0 으로 닫는다
      const rise = Math.min(1, t / attack);
      const close = Math.min(1, (length - t) / 0.03);
      const wobble = tremolo ? 1 - tremolo.depth * (0.5 - 0.5 * Math.cos(2 * Math.PI * tremolo.hz * t)) : 1;
      out[from + i] += gain * rise * close * wobble * v;
    }
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] *= PEAK / peak;
  return out;
}

/**
 * 종 하나의 파형(-1~1). 앞 BELL_PREROLL_SECONDS 초는 들리지 않는 낮은 소리(humLevel)이고 그 뒤에 가락이 나온다.
 * volume 0~1 은 가락에만 곱한다. repeat 은 가락을 이어서 울리는 횟수(1~BELL_REPEAT_MAX).
 */
export function renderBell(soundId: string, kind: BellKind, volume = 1, humLevel = 0, repeat = 1): Float32Array {
  const melody = renderMelody(bellSound(soundId), kind, cleanBellRepeat(repeat));
  const lead = Math.round(BELL_PREROLL_SECONDS * BELL_SAMPLE_RATE);
  const out = new Float32Array(lead + melody.length);
  if (humLevel > 0) {
    for (let i = 0; i < out.length; i++) out[i] = humLevel * Math.sin((2 * Math.PI * HUM_HZ * i) / BELL_SAMPLE_RATE);
  }
  const v = Math.max(0, Math.min(1, volume));
  for (let i = 0; i < melody.length; i++) out[lead + i] += v * melody[i];
  return out;
}

/** 16비트 모노 WAV 파일 내용 */
export function wavBytes(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // 모노
  view.setUint32(24, BELL_SAMPLE_RATE, true);
  view.setUint32(28, BELL_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  }
  return bytes;
}
