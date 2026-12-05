import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// 시설 장비에서 도는 종소리 프로그램의 순수 함수들 (실행 진입점은 import 시 돌지 않는다)
import {
  PREROLL_SECONDS,
  chimeWav,
  dueBell,
  helperCommand,
  humWav,
  kstDay,
  nextBell,
  playCommand,
  playStartAt,
  playTimeoutMs,
} from "../../../public/access-agent/bell.mjs";

const at = (iso: string) => Date.parse(iso);

describe("종소리 WAV", () => {
  const samples = (buf: Buffer) => {
    const out: number[] = [];
    for (let i = 44; i < buf.length; i += 2) out.push(buf.readInt16LE(i) / 32767);
    return out;
  };
  // 표본이 수십만 개라 Math.max(...xs) 는 스택이 넘친다
  const peak = (xs: number[]) => xs.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

  it("16비트 모노 WAV 이고, 앞 2초는 들리지 않는 낮은 소리 뒤에 가락이 나온다", () => {
    const buf: Buffer = chimeWav("start", 0.8, 0.003);
    expect(buf.toString("ascii", 0, 4)).toBe("RIFF");
    expect(buf.toString("ascii", 8, 12)).toBe("WAVE");
    expect(buf.readUInt16LE(22)).toBe(1); // 모노
    expect(buf.readUInt16LE(34)).toBe(16);
    expect(buf.readUInt32LE(40)).toBe(buf.length - 44);
    const rate = buf.readUInt32LE(24);
    const s = samples(buf);
    expect(peak(s.slice(0, PREROLL_SECONDS * rate - 10))).toBeLessThan(0.004);
    const melody = peak(s.slice(PREROLL_SECONDS * rate));
    expect(melody).toBeGreaterThan(0.3);
    expect(melody).toBeLessThanOrEqual(1); // 찢어지지 않게
    expect(s.length / rate).toBeGreaterThan(6);
  });

  it("음량 0 이면 가락이 없고, 시작종과 끝종은 다른 소리다", () => {
    const silent = samples(chimeWav("start", 0, 0));
    expect(peak(silent)).toBe(0);
    expect(chimeWav("start", 0.8).equals(chimeWav("end", 0.8))).toBe(false);
  });

  it("절전 방지 소리는 이어 붙여도 끊기지 않게 정확히 주기 단위로 끝난다", () => {
    const buf: Buffer = humWav(0.003);
    const s = samples(buf);
    expect(Math.abs(s[0])).toBeLessThan(1e-4);
    // 마지막 표본 다음이 다시 0 근처 (30Hz × 10초 = 300주기)
    const rate = buf.readUInt32LE(24);
    expect(s.length).toBe(10 * rate);
    expect(peak(s)).toBeLessThan(0.004);
  });
});

describe("언제 울릴지", () => {
  const days = {
    "2026-12-07": [
      { minute: 960, time: "16:00", kind: "start", no: 1 },
      { minute: 1010, time: "16:50", kind: "end", no: 1 },
      { minute: 1440, time: "24:00", kind: "end", no: 8 },
    ],
  };
  const config = { enabled: true, start: true, end: true, days };

  it("한국 날짜는 PC 시간대와 무관하게 계산한다", () => {
    expect(kstDay(at("2026-12-06T15:00:00Z")).date).toBe("2026-12-07");
    expect(kstDay(at("2026-12-07T14:59:59Z")).date).toBe("2026-12-07");
    expect(kstDay(at("2026-12-07T10:00:00Z")).dayStart).toBe(at("2026-12-07T00:00:00+09:00"));
  });

  it("종 시각 몇 초 전부터 잡히고, 이미 울린 종과 한참 지난 종은 건너뛴다", () => {
    const bellAt = at("2026-12-07T16:00:00+09:00");
    expect(dueBell(config, bellAt - 10_000, new Set())).toBeNull();
    const due = dueBell(config, playStartAt(bellAt) - 1000, new Set());
    expect(due).toMatchObject({ key: "2026-12-07 16:00 start", kind: "start", at: bellAt });
    expect(dueBell(config, bellAt, new Set([due!.key]))).toBeNull();
    expect(dueBell(config, bellAt + 60_000, new Set())).toBeNull(); // PC 가 잠들었다 깬 경우
  });

  it("꺼져 있거나 그 종류를 껐으면 울리지 않는다", () => {
    const bellAt = at("2026-12-07T16:00:00+09:00");
    expect(dueBell({ ...config, enabled: false }, bellAt, new Set())).toBeNull();
    expect(dueBell({ ...config, start: false }, bellAt, new Set())).toBeNull();
    expect(dueBell({ ...config, start: false }, at("2026-12-07T16:50:00+09:00"), new Set())).toMatchObject({ kind: "end" });
    expect(dueBell(null, bellAt, new Set())).toBeNull();
  });

  it("자정 종(24:00)은 날짜가 넘어간 직후에도 전날 목록에서 찾는다", () => {
    const midnight = at("2026-12-08T00:00:00+09:00");
    expect(dueBell(config, midnight - 1000, new Set())).toMatchObject({ key: "2026-12-07 24:00 end", at: midnight });
    expect(dueBell(config, midnight + 2000, new Set())).toMatchObject({ key: "2026-12-07 24:00 end" });
  });
});

describe("다음 종", () => {
  const config = {
    enabled: true,
    start: true,
    end: false,
    days: {
      "2026-12-07": [
        { minute: 960, time: "16:00", kind: "start", no: 1 },
        { minute: 1010, time: "16:50", kind: "end", no: 1 },
        { minute: 1020, time: "17:00", kind: "start", no: 2 },
      ],
      "2026-12-08": [{ minute: 960, time: "16:00", kind: "start", no: 1 }],
    },
  };
  it("켜 둔 종류 가운데 지금 이후 가장 가까운 것, 오늘 끝났으면 내일 첫 종", () => {
    expect(nextBell(config, at("2026-12-07T16:10:00+09:00"))).toMatchObject({ time: "17:00", no: 2 });
    expect(nextBell(config, at("2026-12-07T18:00:00+09:00"))).toMatchObject({ time: "16:00", at: at("2026-12-08T16:00:00+09:00") });
    expect(nextBell({ ...config, enabled: false }, at("2026-12-07T16:10:00+09:00"))).toBeNull();
    expect(nextBell(config, at("2026-12-09T10:00:00+09:00"))).toBeNull();
  });
});

describe("재생 명령", () => {
  it("윈도우는 powershell 의 SoundPlayer, 경로의 작은따옴표는 두 번 적는다", () => {
    const cmd = playCommand("win32", "C:\\srm-access-agent\\bell\\it's.wav", "");
    expect(cmd[0]).toBe("powershell.exe");
    expect(cmd.at(-1)).toBe("(New-Object System.Media.SoundPlayer 'C:\\srm-access-agent\\bell\\it''s.wav').PlaySync()");
    // 종이 켜져 있는 동안 띄워 두는 도우미: PC 가 잠들지 않게 하고, 절전 방지 소리를 켰으면 되풀이한다
    expect(helperCommand("win32", "C:\\a\\hum.wav")!.at(-1)).toContain("PlayLooping()");
    expect(helperCommand("win32", "C:\\a\\hum.wav")!.at(-1)).toContain("SetThreadExecutionState");
    expect(helperCommand("win32", null)!.at(-1)).not.toContain("PlayLooping()");
    // 종소리 프로그램이 강제로 꺼져도 혼자 남지 않게 부모가 사라지면 끝난다
    expect(helperCommand("win32", null, 4321)!.at(-1)).toContain("while (Get-Process -Id 4321 -ErrorAction SilentlyContinue)");
  });

  it("재생을 기다리는 시간은 WAV 길이에 맞춘다 — 길게 반복한 종이 중간에 끊기지 않는다", () => {
    const dir = mkdtempSync(join(tmpdir(), "bell-test-"));
    try {
      const short = join(dir, "short.wav");
      writeFileSync(short, chimeWav("start", 0.8, 0.003));
      expect(playTimeoutMs(short)).toBe(20_000);
      // 60초짜리 WAV (초당 44,100바이트)
      const long = join(dir, "long.wav");
      const wav = Buffer.alloc(44 + 44_100 * 60);
      wav.writeUInt32LE(44_100, 28);
      writeFileSync(long, wav);
      expect(playTimeoutMs(long)).toBe(70_000);
      expect(playTimeoutMs(join(dir, "없는 파일.wav"))).toBe(20_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("macOS 는 afplay, 리눅스는 aplay, SRM_BELL_PLAYER 를 주면 그 명령", () => {
    expect(playCommand("darwin", "/tmp/a.wav", "")).toEqual(["afplay", "/tmp/a.wav"]);
    expect(playCommand("linux", "/tmp/a.wav", "")).toEqual(["aplay", "-q", "/tmp/a.wav"]);
    expect(playCommand("win32", "/tmp/a.wav", "mpv --no-video {file}")).toEqual(["mpv", "--no-video", "/tmp/a.wav"]);
    expect(helperCommand("darwin", "/tmp/hum.wav")).toBeNull();
  });
});
