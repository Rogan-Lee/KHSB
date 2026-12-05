"use client";

import { Bell as BellIcon, BellOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Switch } from "seed-design/ui/switch";
import { toast } from "sonner";

import { getServerNow } from "@/actions/bell";
import { Notice, Section, StatusBadge } from "@/components/backoffice/ui";
import { Button } from "@/components/ui/button";
import { DEFAULT_BELL_SOUND } from "@/lib/bell-sounds";
import { bellsFor, isVacationDay, periodsFor, type Bell } from "@/lib/class-periods";
import { cn } from "@/lib/utils";

import { hum, scheduleChime } from "./chime";
import { RepeatRow, SoundRow } from "./sound-select";

// 교시 종소리 — 스피커에 연결한 기기에서 이 화면을 켜 두면 교시 시작·끝에 종이 울린다.
// 종 시각 계산과 소리는 모두 이 화면(브라우저) 안에서 한다 → 로그인이 풀리거나 서버가 새로 배포돼도 계속 울린다.

// 가려진 탭은 타이머가 1분에 한 번까지 늦어진다 → 이만큼 앞서 AudioContext 시계에 예약해 둔다.
const LOOKAHEAD_SECONDS = 150;
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;
const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

/** ms → KST 날짜와 그날 0시부터 지난 초 */
function kst(ms: number) {
  const shifted = ms + KST_MS;
  return {
    date: new Date(shifted).toISOString().slice(0, 10),
    second: (shifted % DAY_MS) / 1000,
  };
}

// ─── 설정 — 이 기기의 스피커에 맞춘 값이라 브라우저를 껐다 켜도 남아야 한다(localStorage) ───

const DEFAULTS = {
  start: true,
  end: true,
  volume: 80,
  keepAwake: true,
  startSound: DEFAULT_BELL_SOUND,
  endSound: DEFAULT_BELL_SOUND,
  repeat: 1,
};
type Settings = typeof DEFAULTS;

const SETTINGS_KEY = "bell:settings";
const listeners = new Set<() => void>();
let memory: string | null = null; // 저장소가 막힌 브라우저에서도 이번 탭 동안은 유지

function readSettings(): string | null {
  if (memory !== null) return memory;
  try {
    return localStorage.getItem(SETTINGS_KEY);
  } catch {
    return null;
  }
}

function subscribeSettings(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const raw = useSyncExternalStore(subscribeSettings, readSettings, () => null);
  const settings = useMemo<Settings>(() => {
    try {
      return { ...DEFAULTS, ...(raw ? (JSON.parse(raw) as Partial<Settings>) : null) };
    } catch {
      return DEFAULTS;
    }
  }, [raw]);
  const update = useCallback(
    (patch: Partial<Settings>) => {
      memory = JSON.stringify({ ...settings, ...patch });
      try {
        localStorage.setItem(SETTINGS_KEY, memory);
      } catch {
        // 저장 실패 — 이번 탭에서만 유지
      }
      listeners.forEach((notify) => notify());
    },
    [settings],
  );
  return [settings, update];
}

// ─── 화면 ───

function bellLabel(bell: Bell) {
  return `${bell.no}교시 ${bell.kind === "start" ? "시작" : "끝"}`;
}

function countdown(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return `${m}분 ${s % 60}초`;
  return `${s}초`;
}

export function BellBoard({ deviceOn = false }: { deviceOn?: boolean }) {
  const [settings, update] = useSettings();
  const [armed, setArmed] = useState(false);
  // 기기 시각(ms). 서버 렌더와 첫 화면에선 비워 둔다(시계는 브라우저에서만 의미가 있다)
  const [deviceNow, setDeviceNow] = useState<number | null>(null);
  // 서버 시각 − 기기 시각. 기기 시계가 틀려도 제시각에 울리게 한다
  const [offset, setOffset] = useState(0);
  const offsetRef = useRef(0);

  const ctxRef = useRef<AudioContext | null>(null);
  const outRef = useRef<GainNode | null>(null);
  const scheduledRef = useRef(new Map<string, () => void>());

  // 화면의 시계
  useEffect(() => {
    const id = setInterval(() => setDeviceNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  // 서버 시각과 맞춰 보기 — 열 때 한 번, 그 뒤 한 시간마다
  useEffect(() => {
    let alive = true;
    const sync = async () => {
      const sent = Date.now();
      try {
        const server = await getServerNow();
        if (!alive) return;
        offsetRef.current = server - (sent + Date.now()) / 2;
        setOffset(offsetRef.current);
      } catch {
        // 로그인이 풀렸거나 새 버전이 배포된 뒤엔 실패한다 — 마지막으로 맞춘 값을 그대로 쓴다
      }
    };
    void sync();
    const id = setInterval(sync, 60 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  /** 소리 낼 준비 — 브라우저 정책상 사용자가 누른 뒤에만 된다 */
  const ensureAudio = useCallback(async () => {
    let ctx = ctxRef.current;
    if (!ctx) {
      ctx = new AudioContext();
      const out = ctx.createGain();
      out.connect(ctx.destination);
      ctxRef.current = ctx;
      outRef.current = out;
      const created = ctx;
      // 기기가 소리를 끊으면(출력 장치가 바뀌는 등) 켜진 척하지 않는다
      created.onstatechange = () => {
        if (created.state !== "running") setArmed(false);
      };
    }
    if (ctx.state !== "running") await ctx.resume();
    return ctx;
  }, []);

  // 음량
  useEffect(() => {
    if (outRef.current) outRef.current.gain.value = settings.volume / 100;
  }, [settings.volume, armed]);

  // 종 예약 — 켜져 있는 동안 1초마다 "곧 울릴 종"을 찾아 AudioContext 시계에 건다
  useEffect(() => {
    if (!armed) return;
    const scheduled = scheduledRef.current;
    const run = () => {
      const ctx = ctxRef.current;
      const out = outRef.current;
      if (!ctx || !out || ctx.state !== "running") return;
      const { date, second } = kst(Date.now() + offsetRef.current);
      for (const bell of bellsFor(date)) {
        if (!(bell.kind === "start" ? settings.start : settings.end)) continue;
        const wait = bell.minute * 60 - second;
        // 지난 종은 뒤늦게 울리지 않는다 (기기가 잠들었다 깬 경우 등)
        if (wait < 0 || wait > LOOKAHEAD_SECONDS) continue;
        const key = `${date} ${bell.time} ${bell.kind}`;
        if (scheduled.has(key)) continue;
        const sound = bell.kind === "start" ? settings.startSound : settings.endSound;
        scheduled.set(key, scheduleChime(ctx, out, sound, bell.kind, ctx.currentTime + wait, settings.repeat));
      }
      // 지난 날짜의 예약 기록은 버린다 (이미 울린 것 — 화면을 몇 달 켜 둬도 쌓이지 않게)
      for (const key of scheduled.keys()) if (!key.startsWith(date)) scheduled.delete(key);
    };
    run();
    const id = setInterval(run, 1000);
    return () => {
      clearInterval(id);
      scheduled.forEach((cancel) => cancel());
      scheduled.clear();
    };
  }, [armed, settings.start, settings.end, settings.startSound, settings.endSound, settings.repeat]);

  // 스피커 절전 방지 — 들리지 않는 소리를 계속 보낸다
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!armed || !settings.keepAwake || !ctx) return;
    return hum(ctx, ctx.currentTime);
  }, [armed, settings.keepAwake]);

  // 화면이 꺼지지 않게 (지원하는 브라우저에서만, 화면이 보이는 동안)
  useEffect(() => {
    if (!armed || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (released) void sentinel.release();
          else lock = sentinel;
        })
        .catch(() => undefined);
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [armed]);

  async function arm() {
    try {
      await ensureAudio();
      setArmed(true);
    } catch {
      setArmed(false);
      toast.error("소리를 켜지 못했어요. 이 기기의 소리 출력을 확인해 주세요");
    }
  }

  const now = deviceNow === null ? null : kst(deviceNow + offset);
  const bells = now ? bellsFor(now.date) : [];
  const enabled = (bell: Bell) => (bell.kind === "start" ? settings.start : settings.end);
  const next = now ? bells.find((b) => enabled(b) && b.minute * 60 > now.second) : undefined;
  const clock = now ? new Date(now.second * 1000).toISOString().slice(11, 19) : "--:--:--";
  const dayLabel = now
    ? `${Number(now.date.slice(5, 7))}월 ${Number(now.date.slice(8, 10))}일 ${DAY_LABELS[new Date(`${now.date}T00:00:00Z`).getUTCDay()]}요일 · ${isVacationDay(now.date) ? "방학·주말 시간표" : "학기 중 평일 시간표"}`
    : "";
  const clockGap = Math.round(offset / 1000);

  return (
    <div className="flex flex-col gap-x6">
      <Section
        title="이 화면에서 울리기"
        description="설치 없이 지금 이 기기의 스피커로 울려요. 화면을 켜 두는 동안만 울려요."
      >
        {deviceOn && (
          <Notice tone="info" className="mb-x4">
            PC 에서 종을 울리고 있어요. 여기서도 켜면 종이 두 번 울리니 한쪽만 켜 주세요.
          </Notice>
        )}
        <div className="flex flex-col gap-x5 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x2">
              <StatusBadge tone={armed ? "ok" : "gray"} size="large">
                {armed ? "켜짐" : "꺼짐"}
              </StatusBadge>
              <span className="t4-regular text-fg-neutral-subtle">{dayLabel}</span>
            </div>
            <p className="mt-x2 t10-bold tabular-nums text-fg-neutral">{clock}</p>
            <p className="mt-x1 t5-regular text-fg-neutral-muted" aria-live="off">
              {!now ? (
                " "
              ) : next ? (
                <>
                  다음 종 <span className="t5-bold tabular-nums text-fg-neutral">{next.time}</span> · {bellLabel(next)} ·{" "}
                  <span className="tabular-nums">{countdown(next.minute * 60 - now.second)}</span> 뒤
                </>
              ) : (
                "오늘은 더 울릴 종이 없어요"
              )}
            </p>
            {Math.abs(clockGap) >= 5 && (
              <p className="mt-x1 t3-regular text-fg-neutral-subtle">
                이 기기 시계가 {Math.abs(clockGap)}초 {clockGap > 0 ? "늦어요" : "빨라요"}. 종은 서버 시각에 맞춰 울려요.
              </p>
            )}
          </div>
          <Button
            size="lg"
            variant={armed ? "outline" : "default"}
            className="w-full md:w-auto"
            onClick={armed ? () => setArmed(false) : arm}
          >
            {armed ? <BellOff /> : <BellIcon />}
            {armed ? "종소리 끄기" : "종소리 켜기"}
          </Button>
        </div>
        {!armed && (
          <Notice tone="warn" className="mt-x4">
            지금은 종이 울리지 않아요. 이 화면을 새로 열거나 새로 고칠 때마다 &lsquo;종소리 켜기&rsquo;를 한 번 눌러야 해요.
          </Notice>
        )}
      </Section>

      <div className="grid grid-cols-1 gap-x6 lg:grid-cols-2">
        <Section title="오늘 울릴 종" description="교시표대로 교시가 시작할 때와 끝날 때 울려요." flush>
          <ul className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
            {(now ? periodsFor(now.date) : []).map((period) => {
              const [start, end] = bells.filter((b) => b.no === period.no);
              return (
                <li key={period.no} className="flex items-center gap-x3 px-x5 py-x3">
                  <span className="w-14 shrink-0 t4-bold text-fg-neutral">{period.no}교시</span>
                  <BellTime bell={start} enabled={settings.start} isNext={next === start} second={now?.second ?? 0} />
                  <span className="text-fg-placeholder" aria-hidden>
                    ~
                  </span>
                  <BellTime bell={end} enabled={settings.end} isNext={next === end} second={now?.second ?? 0} />
                </li>
              );
            })}
          </ul>
        </Section>

        <Section title="설정" description="이 기기에만 저장돼요." flush>
          <div className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
            <SettingRow title="교시 시작 종" description="교시가 시작할 때 울려요.">
              <Switch
                size="24"
                checked={settings.start}
                onCheckedChange={(checked) => update({ start: checked })}
                inputProps={{ "aria-label": "교시 시작 종" }}
              />
            </SettingRow>
            <SettingRow title="교시 끝 종" description="교시가 끝나고 쉬는 시간이 시작할 때 울려요.">
              <Switch
                size="24"
                checked={settings.end}
                onCheckedChange={(checked) => update({ end: checked })}
                inputProps={{ "aria-label": "교시 끝 종" }}
              />
            </SettingRow>
            <SoundRow
              kind="start"
              value={settings.startSound}
              volume={settings.volume}
              repeat={settings.repeat}
              onChange={(id) => update({ startSound: id })}
            />
            <SoundRow
              kind="end"
              value={settings.endSound}
              volume={settings.volume}
              repeat={settings.repeat}
              onChange={(id) => update({ endSound: id })}
            />
            <RepeatRow value={settings.repeat} onChange={(repeat) => update({ repeat })} />
            <SettingRow title="음량" description="스피커 음량은 스피커와 기기에서도 맞춰 주세요.">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={settings.volume}
                onChange={(e) => update({ volume: Number(e.target.value) })}
                aria-label="종소리 음량"
                className="h-11 w-32 accent-[var(--seed-color-bg-brand-solid)] sm:w-40"
              />
              <span className="w-10 text-right t4-medium tabular-nums text-fg-neutral">{settings.volume}%</span>
            </SettingRow>
            <SettingRow
              title="스피커 절전 방지"
              description="들리지 않는 낮은 소리를 계속 보내 블루투스 스피커가 저절로 꺼지지 않게 해요. 그래도 꺼지는 스피커는 스피커의 자동 꺼짐 기능을 꺼 주세요."
            >
              <Switch
                size="24"
                checked={settings.keepAwake}
                onCheckedChange={(checked) => update({ keepAwake: checked })}
                inputProps={{ "aria-label": "스피커 절전 방지" }}
              />
            </SettingRow>
          </div>
        </Section>
      </div>

      <Section title="이 화면으로 울릴 때">
        <ol className="flex list-decimal flex-col gap-x2 pl-x5 t4-regular text-fg-neutral-muted">
          <li>종을 울릴 기기(데스크 PC나 태블릿)에 블루투스 스피커를 연결하고, &lsquo;들어 보기&rsquo;로 스피커에서 소리가 나는지 확인해요.</li>
          <li>&lsquo;종소리 켜기&rsquo;를 누르고 이 화면을 닫지 않고 둬요. 다른 탭이나 창에 가려져도 울려요.</li>
          <li>기기가 잠들면 울리지 않아요. 기기의 절전(잠자기)을 꺼 두세요.</li>
          <li>한 기기에서만 켜 두세요. 두 기기에서 켜면 종이 겹쳐서 울려요.</li>
        </ol>
      </Section>
    </div>
  );
}

function BellTime({
  bell,
  enabled,
  isNext,
  second,
}: {
  bell: Bell | undefined;
  enabled: boolean;
  isNext: boolean;
  second: number;
}) {
  if (!bell) return null;
  const past = bell.minute * 60 <= second;
  return (
    <span className="flex items-center gap-x1_5">
      <span
        className={cn(
          "t4-medium tabular-nums",
          !enabled ? "text-fg-disabled line-through" : past ? "text-fg-placeholder" : "text-fg-neutral",
        )}
      >
        {bell.time}
      </span>
      {isNext && <StatusBadge tone="brand">다음</StatusBadge>}
      {!enabled && <span className="sr-only">울리지 않음</span>}
    </span>
  );
}

function SettingRow({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-x4 px-x5 py-x3">
      <div className="min-w-0">
        <p className="t4-medium text-fg-neutral">{title}</p>
        <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-x2">{children}</div>
    </div>
  );
}
