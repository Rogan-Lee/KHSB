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
export const BELL_SOUNDS_VERSION = 1;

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

// ─── 가락 ────────────────────────────────────────────────────────────

/** 같은 간격으로 이어지는 음들. 마지막 음은 길게 남긴다 */
function run(pitches: string, gap: number, length: number, lastLength = length * 1.7): Note[] {
  const list = pitches.split(" ");
  return list.map((p, i): Note => [p, i * gap, i === list.length - 1 ? lastLength : length]);
}

const CHIMES: BellSound[] = [
  {
    id: "school",
    name: "학교 종",
    description: "딩동댕동. 가장 익숙한 학교 종 가락이에요.",
    timbre: CHIME,
    start: run("E5 C5 D5 G4", 0.62, 1.5),
    end: run("G4 D5 E5 C5", 0.62, 1.5),
  },
  {
    id: "soft",
    name: "부드러운 차임",
    description: "맑은 음 네 개가 천천히 올라가요. 끝종은 내려와요.",
    timbre: SOFT,
    start: run("C5 E5 G5 C6", 0.5, 1.6),
    end: run("C6 G5 E5 C5", 0.5, 1.6),
  },
  {
    id: "dingdong",
    name: "딩동",
    description: "두 음으로 짧게. 끝종은 세 음으로 내려와요.",
    timbre: BELL,
    start: run("E5 C5", 0.75, 1.8),
    end: run("G5 E5 C5", 0.65, 1.6),
  },
  {
    id: "announce",
    name: "안내 차임",
    description: "안내 방송 앞에 나오는 것 같은 은은한 차임이에요.",
    timbre: VIBRA,
    start: run("G4 C5 E5 G5", 0.48, 1.7),
    end: run("G5 E5 C5 G4", 0.48, 1.7),
  },
  {
    id: "marimba",
    name: "마림바",
    description: "나무 건반의 따뜻하고 통통 튀는 소리예요.",
    timbre: MARIMBA,
    start: run("C5 E5 G5 E5 C6", 0.2, 0.7, 1.3),
    end: run("C6 G5 E5 G5 C5", 0.2, 0.7, 1.3),
  },
  {
    id: "musicbox",
    name: "오르골",
    description: "작고 높은 오르골 소리로 조용히 알려요.",
    timbre: MUSIC_BOX,
    start: run("G5 C6 E6 G6 E6 C6", 0.24, 1.0, 2.0),
    end: run("E6 C6 G5 E5 C5", 0.28, 1.1, 2.2),
  },
  {
    id: "bowl",
    name: "싱잉볼",
    description: "낮고 길게 울리는 한 번의 종. 끝종은 두 번 울려요.",
    timbre: BOWL,
    start: [["F4", 0, 5.5]],
    end: [
      ["F4", 0, 4.5],
      ["F4", 2.0, 4.5],
    ],
  },
  {
    id: "harp",
    name: "하프",
    description: "줄을 쓸어 올리는 하프 소리예요. 끝종은 쓸어 내려요.",
    timbre: HARP,
    start: run("C4 E4 G4 C5 E5 G5 C6", 0.11, 1.6, 2.6),
    end: run("C6 G5 E5 C5 G4 E4 C4", 0.11, 1.6, 2.6),
  },
  {
    id: "kalimba",
    name: "칼림바",
    description: "엄지로 튕기는 작은 건반 소리. 맑고 짧아요.",
    timbre: KALIMBA,
    start: run("G4 C5 D5 E5 G5 C6", 0.22, 0.9, 2.0),
    end: run("C6 G5 E5 D5 C5 G4", 0.24, 0.9, 2.2),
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
      ["A5", 2.0, 3.0, 0.8],
    ],
    end: [
      ["D6", 0, 2.4, 0.8],
      ["C6", 0.34, 2.4, 0.7],
      ["A5", 0.74, 2.6],
      ["E6", 1.1, 2.6, 0.6],
      ["G5", 1.5, 2.8, 0.8],
      ["C5", 2.1, 3.2, 0.9],
    ],
  },
  {
    id: "piano",
    name: "피아노",
    description: "낮은 화음 위로 음 넷이 차례로 올라가요. 끝종은 내려와요.",
    timbre: PIANO,
    start: [
      ["C4", 0, 3.2, 0.6],
      ["G4", 0, 3.2, 0.5],
      ["C5", 0.15, 1.6],
      ["D5", 0.65, 1.6],
      ["E5", 1.15, 1.6],
      ["G5", 1.65, 3.0],
    ],
    end: [
      ["C4", 0, 3.2, 0.6],
      ["G4", 0, 3.2, 0.5],
      ["G5", 0.15, 1.6],
      ["E5", 0.65, 1.6],
      ["D5", 1.15, 1.6],
      ["C5", 1.65, 3.0],
    ],
  },
];

// 저작권이 끝난 곡의 한 대목
const MELODIES: BellSound[] = [
  {
    id: "elise",
    name: "엘리제를 위하여",
    description: "베토벤의 익숙한 첫머리를 오르골 소리로.",
    timbre: MUSIC_BOX,
    start: run("E5 D#5 E5 D#5 E5 B4 D5 C5 A4", 0.27, 0.9, 2.2),
    end: run("C4 E4 A4 B4 E4 G#4 B4 C5", 0.3, 0.9, 2.2),
  },
  {
    id: "canon",
    name: "캐논",
    description: "파헬벨의 캐논 가락을 느리고 부드럽게.",
    timbre: SOFT,
    start: run("F#5 E5 D5 C#5", 0.62, 1.5),
    end: run("B4 A4 B4 C#5 D5", 0.56, 1.4),
  },
  {
    id: "morning",
    name: "아침",
    description: "그리그의 '아침' 첫머리를 플루트 같은 소리로.",
    timbre: FLUTE,
    start: run("G5 E5 D5 C5 D5 E5 G5", 0.32, 0.5, 1.6),
    end: run("E5 D5 C5 D5 E5 D5 C5", 0.32, 0.5, 1.8),
  },
  {
    id: "lullaby",
    name: "자장가",
    description: "브람스의 자장가. 쉬는 시간과 마칠 때 어울려요.",
    timbre: MUSIC_BOX,
    start: [
      ["E5", 0, 0.5],
      ["E5", 0.3, 0.5],
      ["G5", 0.6, 1.3],
      ["E5", 1.5, 0.5],
      ["E5", 1.8, 0.5],
      ["G5", 2.1, 2.2],
    ],
    end: [
      ["E5", 0, 0.5],
      ["G5", 0.3, 0.5],
      ["C6", 0.6, 1.1],
      ["B5", 1.2, 0.9],
      ["A5", 1.8, 0.9],
      ["A5", 2.4, 0.9],
      ["G5", 3.0, 2.4],
    ],
  },
  {
    id: "ode",
    name: "환희의 송가",
    description: "베토벤 교향곡 9번의 가락. 밝고 또렷해요.",
    timbre: VIBRA,
    start: run("E5 E5 F5 G5 G5 F5 E5 D5", 0.3, 0.6, 1.8),
    end: [
      ["C5", 0, 0.6],
      ["C5", 0.3, 0.6],
      ["D5", 0.6, 0.6],
      ["E5", 0.9, 0.6],
      ["D5", 1.2, 0.75],
      ["C5", 1.65, 0.4],
      ["C5", 1.8, 2.2],
    ],
  },
  {
    id: "twinkle",
    name: "작은 별",
    description: "누구나 아는 '반짝반짝 작은 별' 가락이에요.",
    timbre: CHIME,
    start: run("C5 C5 G5 G5 A5 A5 G5", 0.32, 0.8, 2.0),
    end: run("F5 F5 E5 E5 D5 D5 C5", 0.32, 0.8, 2.2),
  },
  {
    id: "minuet",
    name: "미뉴에트",
    description: "바흐의 음악 수첩에 실린 사장조 미뉴에트. 단정하고 가벼워요.",
    timbre: HARP,
    start: [
      ["D5", 0, 0.8],
      ["G4", 0.4, 0.5],
      ["A4", 0.6, 0.5],
      ["B4", 0.8, 0.5],
      ["C5", 1.0, 0.5],
      ["D5", 1.2, 0.8],
      ["G4", 1.6, 0.8],
      ["G4", 2.0, 2.2],
    ],
    end: [
      ["E5", 0, 0.8],
      ["C5", 0.4, 0.5],
      ["D5", 0.6, 0.5],
      ["E5", 0.8, 0.5],
      ["F#5", 1.0, 0.5],
      ["G5", 1.2, 0.8],
      ["G4", 1.6, 0.8],
      ["G4", 2.0, 2.4],
    ],
  },
  {
    id: "greensleeves",
    name: "그린슬리브스",
    description: "영국의 옛 민요. 차분하고 조금 쓸쓸한 가락이에요.",
    timbre: FLUTE,
    start: [
      ["A4", 0, 0.5],
      ["C5", 0.26, 0.75],
      ["D5", 0.78, 0.45],
      ["E5", 1.04, 0.6],
      ["F5", 1.43, 0.3],
      ["E5", 1.56, 0.45],
      ["D5", 1.82, 0.75],
      ["B4", 2.34, 0.45],
      ["G4", 2.6, 0.6],
      ["A4", 2.99, 0.3],
      ["B4", 3.12, 0.45],
      ["C5", 3.38, 0.75],
      ["A4", 3.9, 2.4],
    ],
    end: [
      ["C5", 0, 0.5],
      ["B4", 0.39, 0.3],
      ["A4", 0.52, 0.45],
      ["G#4", 0.78, 0.5],
      ["F#4", 1.17, 0.3],
      ["G#4", 1.3, 0.45],
      ["A4", 1.56, 2.8],
    ],
  },
  {
    id: "gymnopedie",
    name: "짐노페디",
    description: "사티의 짐노페디 1번. 느리고 조용해요.",
    timbre: SOFT,
    start: run("F#5 A5 G5 F#5 C#5 B4 C#5 D5 A4", 0.46, 1.0, 2.8),
    end: run("C#5 B4 C#5 D5 A4 F#4", 0.5, 1.0, 3.2),
  },
  {
    id: "mozart",
    name: "모차르트 소나타",
    description: "모차르트 피아노 소나타 16번의 첫머리. 산뜻해요.",
    timbre: PIANO,
    start: [
      ["C5", 0, 1.0],
      ["E5", 0.84, 0.6],
      ["G5", 1.26, 0.6],
      ["B4", 1.68, 0.8],
      ["C5", 2.31, 0.25],
      ["D5", 2.415, 0.25],
      ["C5", 2.52, 2.2],
    ],
    end: [
      ["A5", 0, 1.0],
      ["G5", 0.84, 0.6],
      ["C6", 1.26, 0.6],
      ["G5", 1.68, 0.6],
      ["F5", 2.1, 0.35],
      ["E5", 2.31, 0.25],
      ["F5", 2.415, 0.25],
      ["E5", 2.52, 2.2],
    ],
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

function renderMelody(sound: BellSound, kind: BellKind): Float32Array {
  const notes = sound[kind];
  const { attack, partials, beat, tremolo } = sound.timbre;
  const total = Math.max(...notes.map(([, at, length]) => at + length)) + 0.05;
  const out = new Float32Array(Math.ceil(total * BELL_SAMPLE_RATE));
  for (const [pitch, at, length, gain = 1] of notes) {
    const f = pitchHz(pitch);
    const from = Math.floor(at * BELL_SAMPLE_RATE);
    const count = Math.floor(length * BELL_SAMPLE_RATE);
    for (let i = 0; i < count && from + i < out.length; i++) {
      const t = i / BELL_SAMPLE_RATE;
      let v = 0;
      for (const [ratio, level, fade = 1] of partials) {
        // -60dB 까지 줄어드는 곡선. 높은 배음은 더 빨리 사라진다
        const env = Math.exp((-6.9 * t * fade) / length);
        v += level * env * Math.sin(2 * Math.PI * f * ratio * t);
        if (beat && ratio === 1) v += 0.5 * level * env * Math.sin(2 * Math.PI * (f + beat) * t);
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
 * volume 0~1 은 가락에만 곱한다.
 */
export function renderBell(soundId: string, kind: BellKind, volume = 1, humLevel = 0): Float32Array {
  const melody = renderMelody(bellSound(soundId), kind);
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
