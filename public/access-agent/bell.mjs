#!/usr/bin/env node
// 교시 종소리 — 시설의 PC 한 대(조교들이 쓰는 PC 등)에서 돌며 교시 시작·끝에 스피커로 종을 친다.
//
// 설치하면 바탕화면에 "교시 종소리" 아이콘이 생기고, 윈도우에 로그인할 때도 스스로 켜진다.
// 켜고 끄기·음량·교시표는 대시보드(운영 > 교시 종소리)에서 정하고, 이 프로그램이 1분마다 받아 온다.
// 받아 둔 설정(앞으로 여드레치 종 시각)은 파일에 남겨 두므로 인터넷이 끊겨도 며칠은 혼자 울린다.
// 울린 종·시험 재생 결과·오류·연결된 소리 장치는 서버에 알려 대시보드에서 보이게 한다.
//
// 종소리는 대시보드에서 고른 음원을 서버가 WAV 로 만들어 주고, 이 프로그램이 받아 둔다(음원·음량을 바꿨을 때만 다시 받는다).
// 아직 받지 못했을 때를 위해 기본 가락(학교 종)은 여기서도 직접 만들 수 있다. 소리는 운영체제의 기본 출력 장치로 나간다.
//   윈도우  powershell 의 System.Media.SoundPlayer
//   macOS   afplay            리눅스  aplay
//   SRM_BELL_PLAYER='명령 {file}' 을 주면 그 명령으로 재생한다 (다른 재생기·점검용)
//
// 설정(같은 폴더의 .env 또는 환경변수): SRM_URL, SRM_BELL_TOKEN
// 실행: node bell.mjs            계속 실행 (이미 돌고 있으면 바로 끝난다)
//       node bell.mjs --start    돌고 있지 않으면 뒤에서 켜 두고 끝난다 (로그인할 때 실행되는 바로가기)
//       node bell.mjs --check    위와 같이 켠 뒤 시작종을 한 번 울리고 상태를 보여 준다 (바탕화면 아이콘)
//       node bell.mjs --test     시작종만 한 번 울린다 (설치 직후 소리 확인)

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const BELL_VERSION = "1.0.0";
const HERE = dirname(fileURLToPath(import.meta.url));

function loadDotEnv() {
  const file = join(HERE, ".env");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith("#")) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}
loadDotEnv();

const SRM_URL = (process.env.SRM_URL || "").replace(/\/+$/, "");
const SRM_BELL_TOKEN = process.env.SRM_BELL_TOKEN || "";
const DIR = process.env.SRM_BELL_DIR || join(HERE, "data");
const CONFIG_FILE = join(DIR, "config.json");
const STATUS_FILE = join(DIR, "status.json");
const LOG_FILE = join(DIR, "bell.log");
const PID_FILE = join(DIR, "bell.pid");
const HTTP_TIMEOUT_MS = 15_000;
/** 바뀐 것이 없어도 상태를 다시 알리는 간격 */
const REPORT_MS = 10 * 60_000;

// ─── 소리 만들기 (순수) ───────────────────────────────────────────────

const SAMPLE_RATE = 22_050; // 종소리 대역(2kHz 아래)에는 충분하고 파일이 작다
const E5 = 659.25;
const C5 = 523.25;
const D5 = 587.33;
const G4 = 392.0;
const MELODY = {
  start: [E5, C5, D5, G4], // 딩-동-댕-동
  end: [G4, D5, E5, C5], // 동-댕-딩-동
};
const NOTE_GAP = 0.62;
const NOTE_LENGTH = 1.5;
const LAST_NOTE_LENGTH = 2.6;
const PARTIALS = [
  [1, 0.6],
  [2, 0.22],
  [3, 0.08],
];

// 블루투스 스피커는 조용하면 연결을 재우거나 전원을 끈다 → 종의 첫 음이 잘리거나 아예 안 난다.
// 종 앞에 들리지 않는 낮은 소리를 붙이고(PREROLL), "절전 방지"가 켜져 있으면 그 소리를 계속 보낸다.
// ponytail: 30Hz 는 작은 스피커가 재생하지 못하는 대역이라 안 들린다는 가정 — 세기(humLevel)는 서버가 내려 준다.
//   큰 스피커에서 웅 소리가 나면 서버 값을 낮추고, 그래도 스피커가 꺼지면 스피커 자체의 자동 꺼짐을 끈다.
const HUM_HZ = 30;
export const PREROLL_SECONDS = 2;
const HUM_LOOP_SECONDS = 10; // 30Hz × 10초 = 300주기 — 이어 붙여도 끊기지 않는다

/** 16비트 모노 PCM → WAV 파일 내용 */
function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // 모노
  head.writeUInt32LE(SAMPLE_RATE, 24);
  head.writeUInt32LE(SAMPLE_RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** 종 하나 — 앞에 PREROLL 초의 낮은 소리, 그 뒤 네 음. volume 0~1, humLevel 0~1 */
export function chimeWav(kind, volume = 0.8, humLevel = 0.003) {
  const notes = MELODY[kind] ?? MELODY.start;
  const total = PREROLL_SECONDS + (notes.length - 1) * NOTE_GAP + LAST_NOTE_LENGTH + 0.1;
  const samples = new Float64Array(Math.ceil(total * SAMPLE_RATE));
  for (let i = 0; i < samples.length; i++) samples[i] = humLevel * Math.sin((2 * Math.PI * HUM_HZ * i) / SAMPLE_RATE);
  notes.forEach((freq, n) => {
    const at = PREROLL_SECONDS + n * NOTE_GAP;
    const length = n === notes.length - 1 ? LAST_NOTE_LENGTH : NOTE_LENGTH;
    const from = Math.floor(at * SAMPLE_RATE);
    const count = Math.floor(length * SAMPLE_RATE);
    for (let i = 0; i < count && from + i < samples.length; i++) {
      const t = i / SAMPLE_RATE;
      // 바로 커졌다가(10ms) 길게 사라진다
      const envelope = Math.min(1, t / 0.01) * Math.exp((-6.9 * t) / length);
      let v = 0;
      for (const [multiple, level] of PARTIALS) v += level * Math.sin(2 * Math.PI * freq * multiple * t);
      samples[from + i] += volume * envelope * v;
    }
  });
  return wav(samples);
}

/** 절전 방지용 낮은 소리 — 이어 붙여 계속 재생한다 */
export function humWav(humLevel = 0.003) {
  const samples = new Float64Array(HUM_LOOP_SECONDS * SAMPLE_RATE);
  for (let i = 0; i < samples.length; i++) samples[i] = humLevel * Math.sin((2 * Math.PI * HUM_HZ * i) / SAMPLE_RATE);
  return wav(samples);
}

// ─── 언제 울릴지 (순수) ───────────────────────────────────────────────

const KST_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** ms → 한국 날짜("YYYY-MM-DD")와 그날 0시(ms). PC 의 시간대 설정과 무관하게 계산한다 */
export function kstDay(ms) {
  const shifted = ms + KST_MS;
  const dayStart = shifted - (shifted % DAY_MS) - KST_MS;
  return { date: new Date(shifted).toISOString().slice(0, 10), dayStart };
}

/** 재생 명령이 뜨는 데 걸리는 시간만큼 먼저 시작한다 (윈도우 powershell 기준 약 0.7초) */
const LEAD_MS = 700;
/** 이만큼 넘게 늦었으면 울리지 않는다 (PC 가 잠들었다 깬 경우 등) */
const LATE_MS = 20_000;
/** 1초마다 살펴보므로 이만큼 일찍 잡아 두고, 남은 시간은 기다렸다가 정확히 시작한다 */
const AHEAD_MS = 1_500;
/** 종 시각 at 에 첫 음이 나려면 재생을 언제 시작해야 하는가 */
export const playStartAt = (at) => at - PREROLL_SECONDS * 1000 - LEAD_MS;

/**
 * 지금 울려야 할 종. 없으면 null.
 * config.days = { "YYYY-MM-DD": [{ minute, time, kind, no }] } — minute 은 그날 0시부터의 분(24:00 = 1440)
 * fired = 이미 울린 종의 키 Set
 */
export function dueBell(config, nowMs, fired) {
  if (!config?.enabled) return null;
  // 자정 종(1440분)은 전날 목록에 있다 → 어제 목록도 본다
  for (const ms of [nowMs, nowMs - DAY_MS]) {
    const { date, dayStart } = kstDay(ms);
    for (const bell of config.days?.[date] ?? []) {
      if (bell.kind === "start" ? !config.start : !config.end) continue;
      const at = dayStart + bell.minute * 60_000;
      const key = `${date} ${bell.time} ${bell.kind}`;
      if (fired.has(key)) continue;
      if (nowMs >= playStartAt(at) - AHEAD_MS && nowMs < at + LATE_MS) return { ...bell, key, at };
    }
  }
  return null;
}

/** 운영체제별 재생 명령 [프로그램, 인자…] */
export function playCommand(platform, file, override = process.env.SRM_BELL_PLAYER) {
  if (override) {
    const parts = override.split(/\s+/).filter(Boolean);
    return parts.map((p) => p.replace("{file}", file));
  }
  if (platform === "win32") {
    const quoted = file.replace(/'/g, "''");
    return [
      "powershell.exe",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `(New-Object System.Media.SoundPlayer '${quoted}').PlaySync()`,
    ];
  }
  if (platform === "darwin") return ["afplay", file];
  return ["aplay", "-q", file];
}

/**
 * 윈도우에서 종이 켜져 있는 동안 띄워 두는 도우미(powershell 한 개):
 *  - PC 가 저절로 잠들지 않게 한다 (SetThreadExecutionState — 이 프로세스가 살아 있는 동안만)
 *  - humFile 을 주면 절전 방지 소리를 끊김 없이 되풀이한다
 * 종소리 프로그램(parentPid)이 사라지면 5초 안에 스스로 끝난다 — 강제로 꺼졌을 때 혼자 남아 돌지 않게.
 * 다른 운영체제는 null (절전 방지 소리는 playCommand 를 되풀이한다).
 */
export function helperCommand(platform, humFile, parentPid = process.pid) {
  if (platform !== "win32" || process.env.SRM_BELL_PLAYER) return null;
  const awake =
    "try { Add-Type -Namespace Srm -Name Power -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; " +
    "[void][Srm.Power]::SetThreadExecutionState([uint32]2147483649) } catch { }"; // ES_CONTINUOUS | ES_SYSTEM_REQUIRED
  const hum = humFile
    ? ` $p = New-Object System.Media.SoundPlayer '${humFile.replace(/'/g, "''")}'; $p.PlayLooping();`
    : "";
  const wait = `while (Get-Process -Id ${Number(parentPid)} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 5 }`;
  return ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", `${awake};${hum} ${wait}`];
}

/** 지금 이후 가장 가까운 종 (켜 둔 종류만). 없으면 null */
export function nextBell(config, nowMs) {
  if (!config?.enabled) return null;
  let best = null;
  for (const ms of [nowMs - DAY_MS, nowMs, nowMs + DAY_MS]) {
    const { date, dayStart } = kstDay(ms);
    for (const bell of config.days?.[date] ?? []) {
      if (bell.kind === "start" ? !config.start : !config.end) continue;
      const at = dayStart + bell.minute * 60_000;
      if (at > nowMs && (!best || at < best.at)) best = { ...bell, at };
    }
  }
  return best;
}

// ─── 실행 ────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const log = (...a) => {
  const line = [new Date().toISOString(), ...a].join(" ");
  console.log(line);
  try {
    if (existsSync(LOG_FILE) && statSync(LOG_FILE).size > 2_000_000) writeFileSync(LOG_FILE, "");
    appendFileSync(LOG_FILE, `${line}\n`);
  } catch {
    /* 기록 실패가 종을 막지 않게 */
  }
};

/**
 * 재생이 끝나기를 기다려 주는 시간(ms) — WAV 길이에 10초를 더한다(짧아도 20초).
 * 반복해서 길게 만든 종(1분쯤)이 중간에 끊기지 않게 한다. 길이를 못 읽으면 20초.
 */
export function playTimeoutMs(file) {
  try {
    const wav = readFileSync(file);
    const byteRate = wav.readUInt32LE(28);
    const seconds = byteRate > 0 ? (wav.length - 44) / byteRate : 0;
    return Math.max(20_000, Math.round(seconds * 1000) + 10_000);
  } catch {
    return 20_000;
  }
}

function run(command, timeoutMs) {
  return new Promise((done) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      done(error);
    };
    let child;
    try {
      child = spawn(command[0], command.slice(1), { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    } catch (e) {
      return finish(e.message);
    }
    let stderr = "";
    child.stderr?.on("data", (d) => (stderr += String(d)));
    const timer = setTimeout(() => {
      child.kill();
      finish("재생이 끝나지 않아 멈췄습니다");
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      finish(`재생 프로그램을 실행하지 못했습니다: ${e.message}`);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      finish(code === 0 ? null : `재생 실패(${code}) ${stderr.trim().slice(0, 200)}`);
    });
  });
}

/** 연결된 소리 장치 이름 (윈도우만) — 블루투스 스피커가 끊겼는지 대시보드에서 보려는 것 */
function listOutputs() {
  if (process.platform !== "win32") return Promise.resolve(null);
  return new Promise((done) => {
    let out = "";
    let child;
    try {
      child = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-PnpDevice -Class AudioEndpoint -PresentOnly -Status OK | ForEach-Object { $_.FriendlyName }",
        ],
        { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
      );
    } catch {
      return done(null);
    }
    const timer = setTimeout(() => child.kill(), 15_000);
    child.stdout.on("data", (d) => (out += d.toString("utf8")));
    child.on("error", () => done(null));
    child.on("exit", () => {
      clearTimeout(timer);
      const names = out
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      done(names.length ? names : null);
    });
  });
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, file);
}

/**
 * 같은 PC 에서 두 개가 돌면 종이 겹친다 — 먼저 뜬 것이 살아 있으면 물러난다.
 * 재부팅 뒤에는 같은 번호(pid)를 다른 프로그램이 쓸 수 있으므로, 상태 파일이 최근(3분 안)에 갱신됐을 때만 살아 있다고 본다.
 */
function anotherInstanceRunning() {
  const pid = Number(readJson(PID_FILE)?.pid);
  if (!pid || pid === process.pid) return false;
  const aliveAt = Date.parse(readJson(STATUS_FILE)?.aliveAt ?? "");
  if (!(Date.now() - aliveAt < 3 * 60_000)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM"; // 있지만 권한이 달라 신호를 못 보낸 경우
  }
}

async function srm(method, body) {
  const q = method === "GET" ? `?bv=${encodeURIComponent(body ?? "none")}` : "";
  const res = await fetch(`${SRM_URL}/api/access-agent/bell${q}`, {
    method,
    headers: { Authorization: `Bearer ${SRM_BELL_TOKEN}`, ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
    body: method === "POST" ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`서버가 ${res.status} 로 응답했습니다`);
  return res.json();
}

const soundFiles = () => ({
  // 서버에서 받은 음원 (대시보드에서 고른 것)
  start: join(DIR, "start.wav"),
  end: join(DIR, "end.wav"),
  // 받지 못했을 때 쓰는 기본 가락 (여기서 만든다)
  fallbackStart: join(DIR, "fallback-start.wav"),
  fallbackEnd: join(DIR, "fallback-end.wav"),
  hum: join(DIR, "hum.wav"),
  // 받아 둔 음원의 버전
  marker: join(DIR, "sound.json"),
});

/** 서버에서 종소리 WAV 하나를 받아 파일로 둔다 */
async function downloadSound(kind, file) {
  const res = await fetch(`${SRM_URL}/api/access-agent/bell/sound?kind=${kind}`, {
    headers: { Authorization: `Bearer ${SRM_BELL_TOKEN}` },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS * 2),
  });
  if (!res.ok) throw new Error(`음원을 받지 못했습니다(${res.status})`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 1000 || bytes.toString("ascii", 0, 4) !== "RIFF") throw new Error("받은 음원이 올바르지 않습니다");
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, file);
}

/** 계속 도는 본체 */
async function serve() {
  if (anotherInstanceRunning()) {
    console.log("이미 실행 중입니다.");
    return;
  }
  writeJson(PID_FILE, { pid: process.pid });
  const files = soundFiles();

  const previous = readJson(STATUS_FILE) ?? {};
  const status = {
    version: BELL_VERSION,
    startedAt: new Date().toISOString(),
    aliveAt: new Date().toISOString(),
    lastBell: previous.lastBell ?? null,
    lastTest: previous.lastTest ?? null,
    outputs: null,
    error: null,
  };
  const saveStatus = () => {
    try {
      writeJson(STATUS_FILE, status);
    } catch (e) {
      log("상태 파일을 쓰지 못했습니다:", e.message);
    }
  };

  /** 이미 울린 종 — 다시 떠도 같은 종을 두 번 치지 않는다 */
  const fired = new Set(previous.lastBell?.key ? [previous.lastBell.key] : []);
  // 지난번에 받아 둔 설정으로 시작한다 — 켜자마자 인터넷이 안 돼도 울린다
  let config = readJson(CONFIG_FILE);
  // PC 가 꺼져 있는 동안 눌러 둔 "울려 보기"가 켜지자마자 울리지 않게, 받아 둔 요청은 처리한 것으로 본다
  let seenTest = config?.testNonce ?? status.lastTest?.nonce ?? null;
  let soundKey = "";
  // 서버에서 받아 둔 음원의 버전 — 설정의 soundVersion 과 같을 때만 그 음원을 쓴다
  let downloadedVersion = readJson(files.marker)?.version ?? null;
  let helper = null; // 윈도우: 잠들지 않게 + 절전 방지 소리 / 그 밖: 절전 방지 소리
  let helperKey = "";
  let busy = false; // 재생 중

  const stopHelper = () => {
    helperKey = "";
    if (helper) helper.kill();
    helper = null;
  };
  /** want: null(끔) | { hum: boolean } */
  const ensureHelper = (want) => {
    const key = want ? `${want.hum}|${soundKey}` : "";
    if (key === helperKey && (helper || !want)) return;
    stopHelper();
    if (!want) return;
    const command = helperCommand(process.platform, want.hum ? files.hum : null) ?? (want.hum ? playCommand(process.platform, files.hum) : null);
    if (!command) return;
    helperKey = key;
    let child;
    try {
      child = spawn(command[0], command.slice(1), { stdio: "ignore", windowsHide: true });
    } catch {
      return;
    }
    helper = child;
    const gone = () => {
      // 끝났으면(한 바퀴 재생이 끝났거나 죽었으면) 다음 틱에 다시 띄운다
      if (helper === child) helper = null;
    };
    child.on("error", gone);
    child.on("exit", gone);
  };
  process.on("exit", stopHelper);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));

  log(`교시 종소리 ${BELL_VERSION} 시작 — 서버 ${SRM_URL || "(설정 없음)"}`);
  saveStatus();

  // ── 서버와 맞추기 (1분마다) ──
  let pollSeconds = 60;
  let reportedKey = "";
  let lastReport = 0;
  const sync = async () => {
    if (!SRM_URL || !SRM_BELL_TOKEN) return;
    try {
      const res = await srm("GET", config?.version);
      pollSeconds = Math.max(15, Number(res.pollSeconds) || pollSeconds);
      // 서버 시각 − 이 PC 시각 → PC 시계가 틀려도 제시각에 울린다
      const clock = { serverNow: res.bellNow, receivedAt: Date.now() };
      if (res.bell) {
        config = { ...res.bell, ...clock };
        writeJson(CONFIG_FILE, config);
        log(`설정 받음 — ${config.enabled ? "켜짐" : "꺼짐"}, 음량 ${config.volume}%`);
      } else if (config) {
        config = { ...config, ...clock };
      }
      // 음원이나 음량이 바뀌었으면 WAV 를 다시 받는다. 실패하면 다음 확인 때 다시 시도하고, 그동안은 기본 가락으로 울린다
      if (config?.soundVersion && config.soundVersion !== downloadedVersion) {
        try {
          await downloadSound("start", files.start);
          await downloadSound("end", files.end);
          downloadedVersion = config.soundVersion;
          writeJson(files.marker, { version: downloadedVersion });
          log("음원 받음");
        } catch (e) {
          log("음원 받기 실패:", e.message);
        }
      }
      const key = createHash("sha256").update(JSON.stringify({ ...status, aliveAt: null })).digest("hex");
      if (key !== reportedKey || Date.now() - lastReport > REPORT_MS) {
        await srm("POST", status);
        reportedKey = key;
        lastReport = Date.now();
      }
      if (status.syncError) {
        status.syncError = null;
        log("서버와 다시 연결됐습니다");
      }
    } catch (e) {
      if (status.syncError !== e.message) log("서버 연결 실패:", e.message);
      status.syncError = e.message;
    }
  };
  (async () => {
    for (;;) {
      await sync();
      await sleep(pollSeconds * 1000);
    }
  })();

  const play = (kind) => {
    const fresh = config?.soundVersion && config.soundVersion === downloadedVersion && existsSync(files[kind]);
    const file = fresh ? files[kind] : kind === "start" ? files.fallbackStart : files.fallbackEnd;
    return run(playCommand(process.platform, file), playTimeoutMs(file));
  };
  let lastAlive = 0;
  let lastOutputs = 0;

  setInterval(async () => {
    const local = Date.now();
    const offset = config?.serverNow && config?.receivedAt ? config.serverNow - config.receivedAt : 0;
    const now = local + offset;

    if (config) {
      const volume = Math.max(0, Math.min(1, Number(config.volume ?? 80) / 100));
      const humLevel = Math.max(0, Math.min(0.05, Number(config.humLevel ?? 0.003)));
      const key = `${volume}|${humLevel}`;
      if (key !== soundKey) {
        try {
          writeFileSync(files.fallbackStart, chimeWav("start", volume, humLevel));
          writeFileSync(files.fallbackEnd, chimeWav("end", volume, humLevel));
          writeFileSync(files.hum, humWav(humLevel));
          soundKey = key;
        } catch (e) {
          status.error = `소리 파일을 만들지 못했습니다: ${e.message}`;
        }
      }
    }

    ensureHelper(config?.enabled && soundKey ? { hum: !!config.keepAwake } : null);

    if (!busy && config && soundKey) {
      const bell = dueBell(config, now, fired);
      const testNonce = config.testNonce && String(config.testNonce) !== String(seenTest ?? "") ? config.testNonce : null;
      if (bell || testNonce) {
        busy = true; // 재생이 끝날 때까지 다음 틱은 건너뛴다 (종이 겹치지 않게)
        try {
          if (bell) {
            fired.add(bell.key);
            if (fired.size > 60) fired.delete(fired.values().next().value);
            const wait = playStartAt(bell.at) - now;
            if (wait > 0) await sleep(wait);
            const error = await play(bell.kind);
            status.lastBell = { key: bell.key, time: bell.time, kind: bell.kind, no: bell.no, at: new Date().toISOString(), ok: !error, error };
            status.error = error;
            log(error ? `${bell.key} 재생 실패: ${error}` : `${bell.key} 울림`);
          } else {
            // 대시보드의 "울려 보기" — 꺼져 있어도 소리 확인은 할 수 있다
            seenTest = testNonce;
            const error = await play("start");
            status.lastTest = { nonce: testNonce, at: new Date().toISOString(), ok: !error, error };
            log(error ? `시험 재생 실패: ${error}` : "시험 재생 완료");
          }
          saveStatus();
          void sync(); // 결과를 바로 알린다
        } finally {
          busy = false;
        }
      }
    }

    if (local - lastOutputs > 10 * 60_000) {
      lastOutputs = local;
      listOutputs().then((names) => {
        if (JSON.stringify(names) !== JSON.stringify(status.outputs)) {
          status.outputs = names;
          saveStatus();
        }
      });
    }
    if (local - lastAlive > 60_000) {
      lastAlive = local;
      status.aliveAt = new Date().toISOString();
      saveStatus();
    }
  }, 1000);
}

/** 돌고 있지 않으면 뒤에서 켠다. 켰으면 true */
function startInBackground() {
  if (anotherInstanceRunning()) return false;
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    cwd: HERE,
    detached: true, // 이 창을 닫아도 계속 돈다
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return true;
}

const hhmm = (ms) => new Date(ms + KST_MS).toISOString().slice(11, 16);

async function main() {
  mkdirSync(DIR, { recursive: true });
  const mode = ["--start", "--check", "--test"].find((m) => process.argv.includes(m)) ?? "serve";

  if (mode === "serve") return serve();

  if (mode === "--start") {
    startInBackground();
    return;
  }

  if (mode === "--check") {
    const started = startInBackground();
    console.log(started ? "교시 종소리를 켰어요." : "교시 종소리가 이미 켜져 있어요.");
    if (started) await sleep(2500); // 뒤에서 뜬 프로그램이 서버에서 설정을 받아 올 시간
  }

  // 시작종을 한 번 울려 스피커를 확인한다 (--check, --test)
  const config = readJson(CONFIG_FILE);
  const files = soundFiles();
  const volume = Math.max(0, Math.min(1, Number(config?.volume ?? 80) / 100));
  let checkFile = files.start;
  // 고른 음원을 아직 받지 못했으면 기본 가락으로 확인한다
  if (!config?.soundVersion || readJson(files.marker)?.version !== config.soundVersion || !existsSync(files.start)) {
    checkFile = join(DIR, "check.wav");
    writeFileSync(checkFile, chimeWav("start", volume));
  }
  const error = await run(playCommand(process.platform, checkFile), playTimeoutMs(checkFile));
  console.log(error ? `소리를 내지 못했어요: ${error}` : "방금 시작종을 한 번 울렸어요. 스피커에서 들렸으면 준비가 끝난 거예요.");
  if (mode === "--check") {
    if (!config) console.log("아직 서버에서 설정을 받지 못했어요. 인터넷 연결을 확인해 주세요.");
    else if (!config.enabled) console.log("지금은 꺼져 있어요. 대시보드 > 운영 > 교시 종소리에서 켜면 교시마다 울려요.");
    else {
      const offset = config.serverNow && config.receivedAt ? config.serverNow - config.receivedAt : 0;
      const next = nextBell(config, Date.now() + offset);
      console.log(next ? `다음 종은 ${hhmm(next.at)} (${next.no}교시 ${next.kind === "start" ? "시작" : "끝"})이에요.` : "오늘은 더 울릴 종이 없어요.");
    }
    console.log("이 창은 곧 닫혀요. 창이 닫혀도 종소리는 계속 켜져 있어요.");
    await sleep(6000);
  }
  process.exitCode = error ? 1 : 0;
}

// 테스트에서 import 할 때는 실행하지 않는다
const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(fileURLToPath(import.meta.url), resolve(process.argv[1]))) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
