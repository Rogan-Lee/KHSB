"use client";

import { Copy, Download, MonitorSpeaker, Volume2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { Switch } from "seed-design/ui/switch";
import { toast } from "sonner";

import { issueBellDeviceToken, requestBellTest, saveBellDevice } from "@/actions/bell";
import { ConfirmDialog } from "@/components/backoffice/confirm-dialog";
import { EmptyState, Notice, Section, StatusBadge, type Tone } from "@/components/backoffice/ui";
import { Button } from "@/components/ui/button";
import type { BellDeviceStatus, BellDeviceView } from "@/lib/bell-device";
import { BELL_INSTALLER_FILENAME, bellInstallCommand, bellInstallerCmd } from "@/lib/bell-installer";

import { RepeatRow, SoundRow } from "./sound-select";

// 시설의 PC 한 대(조교들이 쓰는 PC 등)에 깐 종소리 프로그램의 설정과 상태.
// 설정은 서버에 저장되고 PC 가 1분 안에 받아 간다. 상태는 PC 가 알려 온 것이다.

/** PC 가 이만큼 넘게 소식이 없으면 꺼져 있다고 본다 (서버 기록은 5분 단위) */
const STALE_MS = 12 * 60_000;

const clock = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

function ago(iso: string, now: number) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}시간 전` : `${Math.floor(hours / 24)}일 전`;
}

/** 설치 파일을 이 브라우저에서 만들어 내려받는다 (토큰은 서버에 다시 요청하지 않는다) */
function downloadInstaller(origin: string, token: string) {
  const url = URL.createObjectURL(new Blob([bellInstallerCmd(origin, token)], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = BELL_INSTALLER_FILENAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DeviceBell({
  settings,
  status,
  now,
  appUrl,
}: {
  settings: BellDeviceView;
  status: BellDeviceStatus | null;
  /** 서버가 이 화면을 그린 시각(ms) — "N분 전" 계산을 서버와 브라우저가 똑같이 하도록 */
  now: number;
  /** 대시보드 주소 — 설치 명령을 서버에서 그릴 때 쓴다 (브라우저에서는 지금 주소) */
  appUrl: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [volume, setVolume] = useState(settings.volume);
  // 방금 만든 설치 명령의 토큰 — 이 화면을 떠나면 다시 볼 수 없다
  const [token, setToken] = useState<string | null>(null);
  const [confirmReissue, setConfirmReissue] = useState(false);
  // "울려 보기"를 누른 뒤 결과가 올 때까지 자주 새로 고친다
  const [waitingTest, setWaitingTest] = useState<number | null>(null);

  // 다른 사람이 바꿨거나 저장이 반영되면 슬라이더를 서버 값에 맞춘다 (렌더 중 동기화)
  const [seenVolume, setSeenVolume] = useState(settings.volume);
  if (seenVolume !== settings.volume) {
    setSeenVolume(settings.volume);
    setVolume(settings.volume);
  }

  // 지금 열어 둔 대시보드 주소로 받게 한다 (사용 통제 장비 등록 창과 같음). 서버에서 그릴 때는 설정된 주소로.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => appUrl,
  );

  const waiting = waitingTest !== null && status?.lastTest?.nonce !== waitingTest;
  // 상태는 PC 가 알려 오는 것이라 화면이 떠 있는 동안 주기적으로 다시 읽는다 (설치 직후·시험 재생 중엔 더 자주)
  const fast = waiting || token !== null;
  useEffect(() => {
    const id = setInterval(
      () => {
        if (document.visibilityState === "visible") router.refresh();
      },
      fast ? 5_000 : 30_000,
    );
    return () => clearInterval(id);
  }, [router, fast]);

  function save(patch: Parameters<typeof saveBellDevice>[0], done?: string) {
    startTransition(async () => {
      try {
        await saveBellDevice(patch);
        if (done) toast.success(done);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "저장하지 못했어요");
      }
    });
  }

  function issue() {
    startTransition(async () => {
      try {
        const issued = await issueBellDeviceToken();
        setToken(issued.token);
        setConfirmReissue(false);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "설치 파일을 만들지 못했어요");
      }
    });
  }

  function test() {
    startTransition(async () => {
      try {
        const { nonce } = await requestBellTest();
        setWaitingTest(nonce);
        toast.success("PC 에 보냈어요. 1~2분 안에 시작종이 한 번 울려요");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "보내지 못했어요");
      }
    });
  }

  const title = "PC 에서 자동으로 울리기";
  const description =
    "조교들이 쓰는 PC 처럼 스피커 가까이 있는 PC 에 프로그램을 한 번 설치하면, PC 를 켜기만 해도 교시표대로 종이 울려요.";

  if (!settings.connected) {
    return (
      <Section title={title} description={description}>
        <EmptyState
          compact
          icon={MonitorSpeaker}
          title="아직 연결한 PC 가 없어요"
          description="설치 파일을 만들어 종을 울릴 PC 에서 한 번 실행하면 돼요. 터미널을 열 필요는 없어요."
          action={
            <Button disabled={pending} onClick={issue}>
              설치 파일 만들기
            </Button>
          }
        />
      </Section>
    );
  }

  const seen = status?.seenAt ?? null;
  const stale = !!seen && now - Date.parse(seen) > STALE_MS;

  let badge: { tone: Tone; label: string };
  let note: ReactNode = null;
  if (!seen) {
    badge = { tone: "warn", label: "설치 확인 전" };
    note = token
      ? null
      : "아직 PC 에서 소식이 없어요. 설치 파일을 실행했는지 확인해 주세요. 파일을 잃어버렸다면 아래에서 다시 만들 수 있어요.";
  } else if (stale) {
    badge = { tone: settings.enabled ? "warn" : "gray", label: "PC 꺼짐" };
    note = settings.enabled
      ? `${ago(seen, now)}에 마지막으로 확인됐어요. PC 가 꺼져 있거나 로그인돼 있지 않으면 종이 울리지 않아요.`
      : null;
  } else if (!settings.enabled) {
    badge = { tone: "gray", label: "연결됨 · 꺼짐" };
  } else if (status?.error) {
    badge = { tone: "bad", label: "소리 오류" };
    note = `마지막 종을 울리지 못했어요: ${status.error}`;
  } else {
    badge = { tone: "ok", label: "켜짐" };
  }

  return (
    <Section
      title={title}
      description={description}
      actions={
        <StatusBadge tone={badge.tone} size="large">
          {badge.label}
        </StatusBadge>
      }
      flush
    >
      {note && (
        <div className="px-x5 pb-x4">
          <Notice tone={badge.tone === "bad" ? "bad" : "warn"}>{note}</Notice>
        </div>
      )}

      {token && (
        <div className="flex flex-col gap-x3 border-t border-stroke-neutral-muted px-x5 py-x4">
          <p className="t4-bold text-fg-neutral">종을 울릴 PC 에 설치하기</p>
          <ol className="flex list-decimal flex-col gap-x2 pl-x5 t4-regular text-fg-neutral-muted">
            <li>
              아래 버튼으로 설치 파일을 받아요. <b>종을 울릴 PC 에서 이 화면을 열어 받으면</b> 파일을 옮길 필요가 없어요.
              <div className="mt-x2">
                <Button
                  onClick={() => {
                    try {
                      downloadInstaller(origin, token);
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "설치 파일을 만들지 못했어요");
                    }
                  }}
                >
                  <Download />
                  설치 파일 받기
                </Button>
              </div>
            </li>
            <li>
              받은 <b>{BELL_INSTALLER_FILENAME}</b> 파일을 두 번 눌러 실행해요. 브라우저가 &lsquo;위험할 수 있는 파일&rsquo;이라고 하면 <b>유지</b>를, 윈도우가 실행할지 물으면 <b>실행</b>(또는 &lsquo;추가 정보&rsquo; → &lsquo;실행&rsquo;)을 눌러요.
            </li>
            <li>
              검은 창에 &lsquo;설치가 끝났습니다&rsquo;가 보이고 시작종이 한 번 울려요. 바탕화면에 &lsquo;교시 종소리&rsquo; 아이콘도 생겨요. 안 들리면 스피커 연결과 윈도우의 기본 출력 장치를 확인해요.
            </li>
            <li>이 화면의 표시가 &lsquo;연결됨&rsquo;으로 바뀌면 아래에서 &lsquo;PC 에서 종 울리기&rsquo;를 켜요.</li>
          </ol>
          <p className="t3-regular text-fg-neutral-subtle">
            설치 파일은 지금만 받을 수 있어요. 화면을 닫았다면 아래 &lsquo;설치 파일 다시 만들기&rsquo;로 새로 만들면 돼요. 설치가 끝난 뒤에는 파일을 지워도 돼요.
          </p>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center t3-medium text-fg-neutral-subtle">파일 대신 터미널로 설치하기</summary>
            <div className="mt-x1 flex items-start gap-x2">
              <code className="min-w-0 flex-1 break-all rounded-r2 bg-bg-layer-fill px-x3 py-x2 t3-regular text-fg-neutral">
                {bellInstallCommand(origin, token)}
              </code>
              <Button
                variant="outline"
                size="icon"
                aria-label="설치 명령 복사"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(bellInstallCommand(origin, token));
                    toast.success("설치 명령을 복사했어요");
                  } catch {
                    toast.error("복사하지 못했어요. 명령을 직접 선택해 복사해 주세요");
                  }
                }}
              >
                <Copy />
              </Button>
            </div>
            <p className="mt-x1_5 t3-regular text-fg-neutral-subtle">시작 버튼을 우클릭해 터미널(Windows PowerShell)을 열고 붙여 넣어요. 관리자 권한은 필요 없어요.</p>
          </details>
        </div>
      )}

      <div className="divide-y divide-stroke-neutral-muted border-t border-stroke-neutral-muted">
        <Row title="PC 에서 종 울리기" description="켜 두면 PC 가 켜져 있는 동안 교시 시작·끝에 종을 쳐요.">
          <Switch
            size="24"
            checked={settings.enabled}
            disabled={pending}
            onCheckedChange={(checked) =>
              save({ enabled: checked }, checked ? "PC 에서 종을 울려요. 1분 안에 반영돼요" : "PC 의 종을 껐어요")
            }
            inputProps={{ "aria-label": "PC 에서 종 울리기" }}
          />
        </Row>
        <Row title="교시 시작 종" description="교시가 시작할 때 울려요.">
          <Switch
            size="24"
            checked={settings.start}
            disabled={pending}
            onCheckedChange={(checked) => save({ start: checked })}
            inputProps={{ "aria-label": "PC 교시 시작 종" }}
          />
        </Row>
        <Row title="교시 끝 종" description="교시가 끝나고 쉬는 시간이 시작할 때 울려요.">
          <Switch
            size="24"
            checked={settings.end}
            disabled={pending}
            onCheckedChange={(checked) => save({ end: checked })}
            inputProps={{ "aria-label": "PC 교시 끝 종" }}
          />
        </Row>
        <SoundRow
          kind="start"
          value={settings.startSound}
          volume={volume}
          repeat={settings.repeat}
          disabled={pending}
          onChange={(id) => save({ startSound: id })}
        />
        <SoundRow
          kind="end"
          value={settings.endSound}
          volume={volume}
          repeat={settings.repeat}
          disabled={pending}
          onChange={(id) => save({ endSound: id })}
        />
        <RepeatRow value={settings.repeat} disabled={pending} onChange={(repeat) => save({ repeat })} />
        <Row title="음량" description="스피커와 PC 의 음량도 같이 맞춰 주세요.">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={volume}
            disabled={pending}
            onChange={(e) => setVolume(Number(e.target.value))}
            // 끌다가 놓았을 때만 저장한다
            onPointerUp={() => volume !== settings.volume && save({ volume })}
            onKeyUp={() => volume !== settings.volume && save({ volume })}
            aria-label="PC 종소리 음량"
            className="h-11 w-32 accent-[var(--seed-color-bg-brand-solid)] sm:w-40"
          />
          <span className="w-10 text-right t4-medium tabular-nums text-fg-neutral">{volume}%</span>
        </Row>
        <Row
          title="블루투스 스피커 절전 방지"
          description="들리지 않는 낮은 소리를 계속 보내 스피커가 저절로 꺼지지 않게 해요. 유선 스피커라면 꺼도 돼요."
        >
          <Switch
            size="24"
            checked={settings.keepAwake}
            disabled={pending}
            onCheckedChange={(checked) => save({ keepAwake: checked })}
            inputProps={{ "aria-label": "블루투스 스피커 절전 방지" }}
          />
        </Row>
        <Row
          title="울려 보기"
          description={
            waiting
              ? "PC 가 받아 가는 중이에요. 1~2분 걸려요."
              : status?.lastTest
                ? `${clock(status.lastTest.at)} ${status.lastTest.ok ? "울렸어요" : `실패: ${status.lastTest.error ?? "알 수 없는 오류"}`}`
                : "PC 의 스피커로 고른 시작종을 한 번 울려요. 꺼져 있어도 소리 확인은 할 수 있어요."
          }
        >
          <Button variant="secondary" disabled={pending} onClick={test}>
            <Volume2 />
            울려 보기
          </Button>
        </Row>
      </div>

      <dl className="grid grid-cols-1 gap-x-x6 gap-y-x2 border-t border-stroke-neutral-muted px-x5 py-x4 t3-regular text-fg-neutral-subtle sm:grid-cols-2">
        <Fact label="PC 확인">{seen ? `${ago(seen, now)} (${clock(seen)})` : "아직 없어요"}</Fact>
        <Fact label="마지막으로 울린 종">
          {status?.lastBell
            ? `${clock(status.lastBell.at)} · ${status.lastBell.no ?? ""}교시 ${status.lastBell.kind === "end" ? "끝" : "시작"}${status.lastBell.ok ? "" : " (실패)"}`
            : "아직 없어요"}
        </Fact>
        <Fact label="연결된 소리 장치">{status?.outputs?.length ? status.outputs.join(", ") : "확인되지 않았어요"}</Fact>
        <Fact label="프로그램 버전">{status?.version ?? "—"}</Fact>
      </dl>

      <details className="border-t border-stroke-neutral-muted px-x5 py-x4">
        <summary className="flex min-h-11 cursor-pointer items-center t4-medium text-fg-neutral">
          쓰는 법 · 블루투스 스피커 · 다른 PC 로 옮기기
        </summary>
        <ul className="mt-x2 flex list-disc flex-col gap-x2 pl-x5 t4-regular text-fg-neutral-muted">
          <li>PC 를 켜고 로그인하면 종소리가 저절로 켜져요. 화면이 잠겨 있어도 울려요.</li>
          <li>
            바탕화면의 <b>교시 종소리</b>를 누르면 시작종이 한 번 울려요. 문 여는 사람이 눌러서 스피커에서 소리가 나는지 확인하면 좋아요.
          </li>
          <li>PC 가 꺼져 있으면 울리지 않아요. 인터넷이 잠깐 끊겨도 받아 둔 시간표대로 며칠은 울려요.</li>
          <li>
            블루투스 스피커는 한 번 연결해 윈도우의 기본 출력 장치로 골라 두고 전원을 꽂아 둬요. 스피커에 &lsquo;자동 꺼짐&rsquo;이 있으면 꺼 주세요. PC 를 켰을 때 스피커가 저절로 다시 연결되는지도 확인해 두세요.
          </li>
          <li>아래 &lsquo;이 화면에서 울리기&rsquo;와 같이 켜면 종이 두 번 울려요. 한쪽만 켜 주세요.</li>
        </ul>
        <div className="mt-x3">
          <Button variant="outline" size="sm" disabled={pending} onClick={() => setConfirmReissue(true)}>
            설치 파일 다시 만들기
          </Button>
          <p className="mt-x1_5 t3-regular text-fg-neutral-subtle">
            다른 PC 로 옮기거나 다시 설치할 때 써요. 새로 만들면 예전 PC 의 연결은 끊겨요.
          </p>
        </div>
      </details>

      <ConfirmDialog
        open={confirmReissue}
        onOpenChange={setConfirmReissue}
        title="설치 파일을 다시 만들까요?"
        description="지금 연결된 PC 는 더 이상 설정을 받지 못해요. 새 설치 파일을 종을 울릴 PC 에서 다시 실행해야 해요."
        confirmLabel="다시 만들기"
        pendingLabel="만드는 중…"
        pending={pending}
        onConfirm={issue}
      />
    </Section>
  );
}

function Row({ title, description, children }: { title: string; description: string; children: ReactNode }) {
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-x2">
      <dt className="shrink-0 text-fg-placeholder">{label}</dt>
      <dd className="min-w-0 break-words text-fg-neutral-muted">{children}</dd>
    </div>
  );
}
