// 종소리 재생(브라우저) — 음원은 src/lib/bell-sounds.ts 가 만든 파형을 그대로 쓴다(PC 프로그램이 받는 WAV 와 같은 소리).
// 모든 소리는 AudioContext 시계(at, 초)에 예약한다 — 탭이 가려져 타이머가 늦어져도 예약한 시각에 정확히 울린다.

import { BELL_PREROLL_SECONDS, BELL_SAMPLE_RATE, cleanBellRepeat, renderBell, type BellKind } from "@/lib/bell-sounds";

export type ChimeKind = BellKind;

// 블루투스 스피커는 조용하면 연결을 재우거나 전원을 끈다 → 종의 첫 음이 잘리거나 아예 안 난다.
// 들리지 않는 낮은 소리를 미리(또는 계속) 보내 깨워 둔다. 종의 파형 앞에도 같은 소리가 붙어 있다.
// ponytail: 30Hz·약 -50dB 는 작은 스피커가 재생하지 못하는 대역이라 안 들린다는 가정.
//   큰 스피커에서 웅 소리가 나면 HUM_LEVEL 을 낮추고, 그래도 스피커가 꺼지면 스피커 자체의 자동 꺼짐을 끈다.
const HUM_HZ = 30;
const HUM_LEVEL = 0.003;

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

// 한 번 만든 파형은 다시 쓴다 (음원 × 시작·끝 × 반복 횟수)
const buffers = new Map<string, AudioBuffer>();

function bufferFor(ctx: AudioContext, soundId: string, kind: ChimeKind, repeat: number): AudioBuffer {
  const key = `${soundId}|${kind}|${repeat}`;
  let buffer = buffers.get(key);
  if (!buffer) {
    const pcm = renderBell(soundId, kind, 1, HUM_LEVEL, repeat);
    buffer = ctx.createBuffer(1, pcm.length, BELL_SAMPLE_RATE);
    buffer.getChannelData(0).set(pcm);
    // ponytail: 길게 반복한 파형은 하나에 몇 MB 다 — 이것저것 들어 보다 쌓이지 않게 여덟 개를 넘으면 비운다
    if (buffers.size >= 8) buffers.clear();
    buffers.set(key, buffer);
  }
  return buffer;
}

/**
 * at(AudioContext 시각)에 첫 음이 나도록 종을 예약한다. 파형 앞의 낮은 소리는 그보다 먼저 시작한다.
 * at 이 코앞이면(미리 듣기) 앞부분을 건너뛰고 바로 가락부터 낸다.
 * repeat 은 가락을 이어서 울리는 횟수. 돌려준 함수를 부르면 아직 안 울린 종도 취소된다.
 * onEnded 는 다 울렸거나 취소됐을 때 한 번 불린다.
 */
export function scheduleChime(
  ctx: AudioContext,
  out: AudioNode,
  soundId: string,
  kind: ChimeKind,
  at: number,
  repeat = 1,
  onEnded?: () => void,
): () => void {
  const source = ctx.createBufferSource();
  source.buffer = bufferFor(ctx, soundId, kind, cleanBellRepeat(repeat));
  if (onEnded) source.onended = onEnded;
  const bus = ctx.createGain(); // 이 종만 끊을 수 있게 따로 묶는다
  source.connect(bus).connect(out);
  const startAt = at - BELL_PREROLL_SECONDS;
  const now = ctx.currentTime;
  if (startAt >= now) source.start(startAt);
  else source.start(now, Math.min(now - startAt, BELL_PREROLL_SECONDS));
  return () => {
    try {
      source.stop();
    } catch {
      // 이미 끝남
    }
    bus.disconnect();
  };
}

let previewCtx: AudioContext | null = null;
let preview: { owner: string; stop: () => void } | null = null;

/** owner 가 내고 있는 미리 듣기를 멈춘다 (다른 곳에서 내는 소리는 그대로 둔다) */
export function stopPreviewChime(owner: string): void {
  if (preview?.owner === owner) preview.stop();
}

/**
 * 음원 미리 듣기 — 이 브라우저의 스피커로 바로 낸다. 듣던 것이 있으면 멈추고 새로 낸다.
 * owner 는 누른 자리를 가리는 이름(같은 이름으로 stopPreviewChime 을 부르면 멈춘다).
 * onEnd 는 다 울렸거나 멈췄을 때 한 번 불린다.
 */
export async function previewChime(
  owner: string,
  soundId: string,
  kind: ChimeKind,
  volume = 0.8,
  repeat = 1,
  onEnd?: () => void,
): Promise<void> {
  previewCtx ??= new AudioContext();
  if (previewCtx.state !== "running") await previewCtx.resume();
  preview?.stop();
  const gain = previewCtx.createGain();
  gain.gain.value = Math.max(0, Math.min(1, volume));
  gain.connect(previewCtx.destination);
  let done = false;
  function finish() {
    if (done) return;
    done = true;
    if (preview?.stop === stop) preview = null;
    gain.disconnect();
    onEnd?.();
  }
  const cancel = scheduleChime(previewCtx, gain, soundId, kind, previewCtx.currentTime, repeat, finish);
  function stop() {
    cancel();
    finish();
  }
  preview = { owner, stop };
}
