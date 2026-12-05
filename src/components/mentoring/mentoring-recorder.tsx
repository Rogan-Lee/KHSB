"use client";

// 멘토링 녹음 — 브라우저 마이크로 녹음해 3분 안팎 구간으로 끊어 올린다.
// 구간마다 바로 올리고 서버가 바로 받아쓰므로, 중간에 탭이 닫혀도 앞 구간은 남고 끝낼 때 기다림이 짧다.
// 녹음을 끝내면 받아쓴 글로 기록 초안을 만들어 onDraft 로 넘긴다 (저장은 멘토가 확인한 뒤).

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, FileText, Mic, Play, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteMentoringRecording, draftMentoringFromRecording } from "@/actions/mentoring-recording";
import { ConfirmDialog } from "@/components/backoffice/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  MAX_SEGMENTS_PER_TAKE,
  RECORDING_RETENTION_DAYS,
  formatClock,
  shouldRotateSegment,
  type RecordingDraft,
  type RecordingTake,
} from "@/lib/mentoring-recording";
import { cn } from "@/lib/utils";

type Phase = "idle" | "starting" | "recording" | "finishing" | "stuck";

type QueuedSegment = { takeId: string; seq: number; blob: Blob; durationSec: number };

type ActiveSegment = {
  recorder: MediaRecorder;
  startedAt: number;
  bytes: number;
  /** 이 구간 파일이 올리기 줄에 들어가면 끝난다 */
  stopped: Promise<void>;
};

type RecordingSession = {
  takeId: string;
  stream: MediaStream;
  startedAt: number;
  segment: ActiveSegment;
};

const UPLOAD_RETRY_DELAYS_MS = [1000, 3000];

function pickMimeType(): string | undefined {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
}

interface Props {
  mentoringId: string;
  /** 이 사람이 들을 수 있는 녹음만 (서버에서 거른 것) */
  takes: RecordingTake[];
  viewerId: string;
  /** 남이 한 녹음도 지울 수 있는지 (원장·시스템 관리자) */
  canDeleteAny: boolean;
  onDraft: (draft: RecordingDraft) => void;
  /** 녹음 중이거나 올리는 중이면 true — 폼이 화면을 떠나는 버튼을 잠근다 */
  onBusyChange: (busy: boolean) => void;
  onRecordingStart?: () => void;
  onRecordingEnd?: () => void;
}

export function MentoringRecorder({
  mentoringId,
  takes,
  viewerId,
  canDeleteAny,
  onDraft,
  onBusyChange,
  onRecordingStart,
  onRecordingEnd,
}: Props) {
  const router = useRouter();
  const [phase, setPhaseState] = useState<Phase>("idle");
  // 버튼을 빠르게 두 번 눌러도 한 번만 실행되게, 다시 그리기 전에도 지금 단계를 알 수 있어야 한다
  const phaseRef = useRef<Phase>("idle");
  function setPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [draftingTakeId, setDraftingTakeId] = useState<string | null>(null);
  /** 올리지 못한 구간이 남은 녹음 (phase = stuck 일 때) */
  const [stuckTakeId, setStuckTakeId] = useState<string | null>(null);

  const sessionRef = useRef<RecordingSession | null>(null);
  const queueRef = useRef<QueuedSegment[]>([]);
  const pumpRef = useRef<Promise<void> | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const finishRef = useRef<(notice?: string) => void>(() => {});

  const busy = phase !== "idle";

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  // 녹음 중·올리는 중에 탭을 닫거나 새로 고치려 하면 브라우저가 한 번 묻는다
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // 화면이 꺼지면 휴대폰 브라우저는 녹음을 멈춘다 — 녹음하는 동안 화면을 켜 둔다 (지원하는 브라우저만)
  useEffect(() => {
    if (phase !== "recording") return;
    const acquire = async () => {
      try {
        wakeLockRef.current = (await navigator.wakeLock?.request("screen")) ?? null;
      } catch {
        // 절전 모드 등으로 거절될 수 있다 — 녹음은 계속한다
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [phase]);

  // 화면을 떠나면(사이드바로 이동 등) 녹음을 멈추고 마지막 구간까지 올린다. 초안은 돌아와서 "초안 채우기"로 만든다.
  useEffect(() => {
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
      const session = sessionRef.current;
      if (!session) return;
      if (session.segment.recorder.state !== "inactive") session.segment.recorder.stop();
      void session.segment.stopped.then(() => {
        session.stream.getTracks().forEach((t) => t.stop());
        return pump();
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 화면을 떠날 때 한 번만
  }, []);

  // ── 올리기 ──────────────────────────────

  async function uploadSegment(item: QueuedSegment): Promise<boolean> {
    const body = new FormData();
    const ext = item.blob.type.includes("mp4") ? "m4a" : "webm";
    body.append("file", new File([item.blob], `segment.${ext}`, { type: item.blob.type }));
    body.append("takeId", item.takeId);
    body.append("seq", String(item.seq));
    body.append("durationSec", String(item.durationSec));
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(`/api/mentoring/${mentoringId}/recordings`, { method: "POST", body });
        if (res.ok) return true;
        // 4xx 는 다시 보내도 같다 — 서버가 준 이유를 보여 주고 멈춘다
        if (res.status >= 400 && res.status < 500) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setError(data?.error ?? "녹음을 올리지 못했어요");
          return false;
        }
      } catch {
        // 연결 끊김 — 아래에서 잠시 뒤 다시
      }
      if (attempt >= UPLOAD_RETRY_DELAYS_MS.length) return false;
      await new Promise((resolve) => setTimeout(resolve, UPLOAD_RETRY_DELAYS_MS[attempt]));
    }
  }

  /** 줄에 쌓인 구간을 앞에서부터 올린다. 실패하면 멈추고 남겨 둔다 (다음 구간이 들어오거나 "다시 올리기"에서 재개). */
  function pump(): Promise<void> {
    if (pumpRef.current) return pumpRef.current;
    const run = (async () => {
      while (queueRef.current.length > 0) {
        if (!(await uploadSegment(queueRef.current[0]))) break;
        queueRef.current.shift();
      }
    })().finally(() => {
      pumpRef.current = null;
      setPendingCount(queueRef.current.length);
    });
    pumpRef.current = run;
    return run;
  }

  // ── 녹음 ──────────────────────────────

  function startSegment(session: { takeId: string; stream: MediaStream; nextSeq: number }): ActiveSegment {
    const seq = session.nextSeq++;
    const chunks: Blob[] = [];
    const mimeType = pickMimeType();
    const recorder = new MediaRecorder(session.stream, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: 32_000, // 말소리엔 충분하다. 3분 ≈ 0.7MB
    });
    const segment: ActiveSegment = {
      recorder,
      startedAt: performance.now(),
      bytes: 0,
      stopped: new Promise((resolve) => {
        recorder.onstop = () => {
          const durationSec = Math.max(1, Math.round((performance.now() - segment.startedAt) / 1000));
          const blob = new Blob(chunks, { type: recorder.mimeType });
          if (blob.size > 0) {
            queueRef.current.push({ takeId: session.takeId, seq, blob, durationSec });
            setPendingCount(queueRef.current.length);
            void pump();
          }
          resolve();
        };
      }),
    };
    recorder.ondataavailable = (e) => {
      if (e.data.size === 0) return;
      chunks.push(e.data);
      segment.bytes += e.data.size;
    };
    recorder.start(5000); // 5초마다 조각을 받아 크기를 센다
    return segment;
  }

  async function start() {
    if (phaseRef.current !== "idle") return;
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("이 브라우저에서는 녹음할 수 없어요. 크롬·엣지·사파리 최신 버전에서 열어 주세요.");
      return;
    }
    setPhase("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch (err) {
      setError(
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "마이크 사용이 막혀 있어요. 주소창의 사이트 설정에서 마이크를 허용해 주세요."
          : "마이크를 찾지 못했어요. 마이크가 연결되어 있는지 확인해 주세요.",
      );
      setPhase("idle");
      return;
    }

    const base = { takeId: crypto.randomUUID(), stream, startedAt: Date.now(), nextSeq: 0 };
    const session: RecordingSession = { ...base, segment: startSegment(base) };
    sessionRef.current = session;

    // 마이크가 뽑히면 브라우저가 녹음을 멈춘다 — 거기까지로 마무리한다
    stream.getAudioTracks()[0]?.addEventListener("ended", () =>
      finishRef.current("마이크 연결이 끊겨 녹음을 끝냈어요"),
    );

    setElapsedSec(0);
    setPhase("recording");
    onRecordingStart?.();
    tickRef.current = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - session.startedAt) / 1000));
      const { segment } = session;
      if (!shouldRotateSegment(performance.now() - segment.startedAt, segment.bytes)) return;
      if (base.nextSeq >= MAX_SEGMENTS_PER_TAKE) {
        finishRef.current("녹음이 3시간을 넘어 끝냈어요");
        return;
      }
      // 새 구간을 먼저 시작하고 앞 구간을 멈춘다 — 말이 빠지지 않고 아주 짧게 겹친다
      session.segment = startSegment(base);
      if (segment.recorder.state !== "inactive") segment.recorder.stop();
    }, 1000);
  }

  async function finish(notice?: string) {
    const session = sessionRef.current;
    if (!session || phaseRef.current !== "recording") return;
    setPhase("finishing");
    if (tickRef.current) clearInterval(tickRef.current);
    if (notice) toast.info(notice);
    onRecordingEnd?.();
    if (session.segment.recorder.state !== "inactive") session.segment.recorder.stop();
    await session.segment.stopped;
    session.stream.getTracks().forEach((t) => t.stop());
    await settle(session.takeId);
  }
  // 타이머·마이크 이벤트에서 부를 때 최신 props(onDraft 등)를 쓰도록
  useEffect(() => {
    finishRef.current = (notice) => void finish(notice);
  });

  /** 남은 구간을 올리고, 다 올라가면 초안을 만든다 */
  async function settle(takeId: string) {
    setPhase("finishing");
    setStuckTakeId(null);
    await pump();
    if (queueRef.current.length > 0) {
      setStuckTakeId(takeId);
      setPhase("stuck");
      return;
    }
    sessionRef.current = null;
    await makeDraft(takeId);
    setPhase("idle");
  }

  /** 못 올린 구간을 버리고 올라간 데까지만으로 마친다 */
  async function finishWithoutPending(takeId: string) {
    queueRef.current = [];
    setPendingCount(0);
    setError(null);
    await settle(takeId);
  }

  async function makeDraft(takeId: string) {
    setDraftingTakeId(takeId);
    try {
      const result = await draftMentoringFromRecording(mentoringId, takeId);
      if (!result.ok) {
        toast.error(result.message);
      } else {
        onDraft(result.draft);
        toast.success(
          result.missingSegments > 0
            ? `초안을 채웠어요. 구간 ${result.missingSegments}개는 아직 글로 옮기지 못해 빠졌어요`
            : "녹음으로 초안을 채웠어요. 확인하고 저장해 주세요",
        );
      }
    } catch {
      toast.error("초안을 만들지 못했어요. 지난 녹음에서 다시 시도해 주세요");
    } finally {
      setDraftingTakeId(null);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-x4">
      <div className="flex flex-col gap-x3 rounded-r3 bg-bg-layer-fill px-x4 py-x3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0" aria-live="polite">
          {phase === "idle" && (
            <>
              <p className="t4-medium text-fg-neutral">녹음을 끝내면 글로 옮겨 아래 칸에 초안을 채워요</p>
              <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">
                녹음 전에 학생에게 알려 주세요. 음성과 받아쓴 글은 {RECORDING_RETENTION_DAYS}일 뒤 지워져요.
              </p>
            </>
          )}
          {phase === "recording" && (
            <>
              <p className="flex items-center gap-x2 t4-bold text-fg-neutral">
                <span
                  className="size-2.5 shrink-0 animate-pulse rounded-full bg-bg-critical-solid motion-reduce:animate-none"
                  aria-hidden
                />
                녹음 중
                <span className="tabular-nums" role="timer" aria-live="off">
                  {formatClock(elapsedSec)}
                </span>
              </p>
              <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">
                {pendingCount > 1
                  ? `올리지 못한 구간 ${pendingCount}개가 있어요. 연결되면 다시 올려요.`
                  : "이 탭을 닫거나 화면을 끄면 녹음이 멈춰요. 다른 메뉴로 가기 전에 녹음을 끝내 주세요."}
              </p>
            </>
          )}
          {phase === "starting" && <p className="t4-medium text-fg-neutral">마이크를 켜고 있어요…</p>}
          {phase === "finishing" && (
            <p className="t4-medium text-fg-neutral">녹음을 글로 옮기고 있어요. 잠시만 기다려 주세요…</p>
          )}
          {phase === "stuck" && (
            <>
              <p className="t4-bold text-fg-critical">녹음 구간 {pendingCount}개를 올리지 못했어요</p>
              <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">
                인터넷 연결을 확인하고 다시 올려 주세요. 이 탭을 닫으면 올리지 못한 구간은 사라져요.
              </p>
            </>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x2 [&>*]:flex-1 sm:[&>*]:flex-none">
          {(phase === "idle" || phase === "starting") && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void start()}
              disabled={phase === "starting" || !!draftingTakeId}
            >
              <Mic />
              녹음 시작
            </Button>
          )}
          {phase === "recording" && (
            <Button type="button" variant="destructive" onClick={() => void finish()}>
              <Square />
              녹음 끝내기
            </Button>
          )}
          {phase === "finishing" && (
            <Button type="button" variant="outline" disabled>
              옮기는 중…
            </Button>
          )}
          {phase === "stuck" && stuckTakeId && (
            <>
              <Button type="button" variant="outline" onClick={() => void finishWithoutPending(stuckTakeId)}>
                빼고 마치기
              </Button>
              <Button type="button" onClick={() => void settle(stuckTakeId)}>
                다시 올리기
              </Button>
            </>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="t3-regular text-fg-critical">
          {error}
        </p>
      )}

      {takes.length > 0 && (
        <div className="flex flex-col gap-x2">
          <p className="t3-medium text-fg-neutral-subtle">
            지난 녹음 · 원장, 총괄 멘토, 담당 멘토, 녹음한 사람만 볼 수 있어요
          </p>
          <ul className="flex flex-col gap-x2">
            {takes.map((take) => (
              <RecordingTakeItem
                key={take.takeId}
                mentoringId={mentoringId}
                take={take}
                canDelete={canDeleteAny || take.recordedById === viewerId}
                drafting={draftingTakeId === take.takeId}
                disabled={busy || !!draftingTakeId}
                recording={busy}
                onDraft={() => void makeDraft(take.takeId)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function RecordingTakeItem({
  mentoringId,
  take,
  canDelete,
  drafting,
  disabled,
  recording,
  onDraft,
}: {
  mentoringId: string;
  take: RecordingTake;
  canDelete: boolean;
  drafting: boolean;
  disabled: boolean;
  recording: boolean;
  onDraft: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState<number | null>(null); // 듣고 있는 구간 순서(배열 위치)
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const startedAt = new Date(take.startedAt).toLocaleString("ko-KR", {
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const untranscribed = take.segments.filter((s) => s.transcript === null).length;
  const current = playing === null ? null : take.segments[playing];

  async function handleDelete() {
    setDeleting(true);
    try {
      await deleteMentoringRecording(mentoringId, take.takeId);
      toast.success("녹음을 지웠어요");
      setConfirmOpen(false);
      router.refresh();
    } catch {
      toast.error("녹음을 지우지 못했어요");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <li className="overflow-hidden rounded-r3 border border-stroke-neutral-muted">
      <div className="flex flex-col gap-x2 px-x4 py-x3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-h-11 min-w-0 items-center gap-x2 text-left"
        >
          <ChevronDown
            className={cn("size-4 shrink-0 text-fg-neutral-subtle transition-transform", open && "rotate-180")}
            aria-hidden
          />
          <span className="min-w-0">
            <span className="block t4-medium text-fg-neutral">
              {startedAt} · <span className="tabular-nums">{formatClock(take.durationSec)}</span>
            </span>
            <span className="block t3-regular text-fg-neutral-subtle">
              {take.recordedByName} 녹음
              {untranscribed > 0 && ` · 구간 ${untranscribed}개는 아직 글로 옮기지 못했어요`}
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-x2">
          <Button type="button" variant="outline" size="sm" onClick={onDraft} disabled={disabled}>
            <FileText />
            {drafting ? "만드는 중…" : "초안 채우기"}
          </Button>
          {canDelete && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmOpen(true)}
              disabled={disabled}
              aria-label={`${startedAt} 녹음 지우기`}
            >
              <Trash2 />
              삭제
            </Button>
          )}
        </div>
      </div>

      {open && (
        <div className="flex flex-col gap-x3 border-t border-stroke-neutral-muted px-x4 py-x3">
          {/* 녹음 중에는 틀지 않는다 — 스피커 소리가 새 녹음에 섞인다 */}
          {current && !recording && (
            <audio
              key={current.id}
              className="w-full"
              controls
              src={`/api/mentoring/${mentoringId}/recordings/${current.id}`}
              onLoadedMetadata={(e) => {
                const audio = e.currentTarget;
                if (audio.duration !== Infinity) {
                  void audio.play().catch(() => {});
                  return;
                }
                // 브라우저가 녹음한 webm 은 길이 정보가 없어 탐색 막대가 안 움직인다 — 끝으로 한 번 보내면 길이를 알아낸다.
                // 그동안 나는 ended 는 무시한다 (fixing).
                audio.dataset.fixing = "1";
                audio.addEventListener("durationchange", () => {
                  if (!audio.dataset.fixing || audio.duration === Infinity) return;
                  delete audio.dataset.fixing;
                  audio.currentTime = 0;
                  void audio.play().catch(() => {});
                });
                audio.currentTime = 1e101;
              }}
              onEnded={(e) => {
                if (e.currentTarget.dataset.fixing) return;
                setPlaying((i) => (i !== null && i + 1 < take.segments.length ? i + 1 : null));
              }}
            />
          )}
          <ol className="flex flex-col gap-x2">
            {take.segments.map((segment, index) => (
              <li key={segment.id} className="flex items-start gap-x2">
                <Button
                  type="button"
                  variant={playing === index ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setPlaying(index)}
                  aria-label={`${formatClock(segment.offsetSec)}부터 듣기`}
                  className="tabular-nums"
                >
                  <Play />
                  {formatClock(segment.offsetSec)}
                </Button>
                <p
                  className={cn(
                    "min-w-0 flex-1 whitespace-pre-wrap py-x1_5 t4-regular",
                    segment.transcript ? "text-fg-neutral" : "text-fg-neutral-subtle",
                  )}
                >
                  {segment.transcript === null
                    ? "아직 글로 옮기지 못했어요. ‘초안 채우기’를 누르면 다시 옮겨요."
                    : segment.transcript || "말소리가 없어요"}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="이 녹음을 지울까요?"
        description="음성 파일과 받아쓴 글이 함께 지워지고 되돌릴 수 없어요. 저장한 멘토링 기록은 그대로 남아요."
        confirmLabel="지우기"
        pendingLabel="지우는 중…"
        destructive
        pending={deleting}
        onConfirm={() => void handleDelete()}
      />
    </li>
  );
}
