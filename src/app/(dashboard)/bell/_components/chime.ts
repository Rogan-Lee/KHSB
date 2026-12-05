// 종소리 — 음원 파일 없이 Web Audio 로 만든다(학교 종 가락, 시작종·끝종이 서로 다르게 들리도록 절반씩).
// 모든 소리는 AudioContext 시계(at, 초)에 예약한다 — 탭이 가려져 타이머가 늦어져도 예약한 시각에 정확히 울린다.

export type ChimeKind = "start" | "end";

const E5 = 659.25;
const C5 = 523.25;
const D5 = 587.33;
const G4 = 392.0;

const MELODY: Record<ChimeKind, number[]> = {
  start: [E5, C5, D5, G4], // 딩-동-댕-동 (내려가며 끝)
  end: [G4, D5, E5, C5], // 동-댕-딩-동 (올라갔다 끝)
};

const NOTE_GAP = 0.62; // 음 사이 간격(초)
const NOTE_LENGTH = 1.5;
const LAST_NOTE_LENGTH = 2.6;

// 블루투스 스피커는 조용하면 연결을 재우거나 전원을 끈다 → 종의 첫 음이 잘리거나 아예 안 난다.
// 들리지 않는 낮은 소리를 미리(또는 계속) 보내 깨워 둔다.
// ponytail: 30Hz·약 -50dB 는 작은 스피커가 재생하지 못하는 대역이라 안 들린다는 가정.
//   큰 스피커에서 웅 소리가 나면 HUM_LEVEL 을 낮추고, 그래도 스피커가 꺼지면 스피커 자체의 자동 꺼짐을 끈다.
const HUM_HZ = 30;
const HUM_LEVEL = 0.003;
export const PREROLL_SECONDS = 3;

/** 깨우는 소리. until 을 주면 그때 멈추고, 안 주면 stop() 할 때까지 계속 */
export function hum(ctx: AudioContext, from: number, until?: number): () => void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = HUM_HZ;
  gain.gain.value = HUM_LEVEL;
  osc.connect(gain).connect(ctx.destination); // 음량 조절과 무관하게 항상 같은 크기
  osc.start(from);
  if (until !== undefined) osc.stop(until);
  return () => {
    try {
      osc.stop();
    } catch {
      // 이미 멈춤
    }
    gain.disconnect();
  };
}

/** 종 음 하나 — 기본음 + 배음 둘, 바로 커졌다가 길게 사라진다 */
function note(ctx: AudioContext, out: AudioNode, freq: number, at: number, length: number) {
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0.0001, at);
  envelope.gain.exponentialRampToValueAtTime(1, at + 0.02);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
  envelope.connect(out);
  for (const [multiple, level] of [
    [1, 0.6],
    [2, 0.22],
    [3, 0.08],
  ]) {
    const osc = ctx.createOscillator();
    const partial = ctx.createGain();
    osc.frequency.value = freq * multiple;
    partial.gain.value = level;
    osc.connect(partial).connect(envelope);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

/** at(AudioContext 시각)에 종을 예약한다. 돌려준 함수를 부르면 아직 안 울린 종도 취소된다 */
export function scheduleChime(ctx: AudioContext, out: AudioNode, kind: ChimeKind, at: number): () => void {
  const bus = ctx.createGain(); // 이 종만 끊을 수 있게 따로 묶는다
  bus.connect(out);
  const notes = MELODY[kind];
  notes.forEach((freq, i) =>
    note(ctx, bus, freq, at + i * NOTE_GAP, i === notes.length - 1 ? LAST_NOTE_LENGTH : NOTE_LENGTH),
  );
  const end = at + (notes.length - 1) * NOTE_GAP + LAST_NOTE_LENGTH;
  const stopHum = hum(ctx, Math.max(ctx.currentTime, at - PREROLL_SECONDS), end);
  return () => {
    bus.disconnect();
    stopHum();
  };
}
