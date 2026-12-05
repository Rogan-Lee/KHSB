"use client";

import { useEffect, useId, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { toast } from "sonner";

import { NativeSelect } from "@/components/admin/native-select";
import { Button } from "@/components/ui/button";
import { BELL_REPEAT_MAX, BELL_SOUND_GROUPS, bellSound, cleanBellRepeat, type BellKind } from "@/lib/bell-sounds";

import { previewChime, stopPreviewChime } from "./chime";

/** 종소리 음원 고르기 + 이 브라우저에서 미리 듣기(반복 횟수까지 그대로). 한 줄(설정 행) 모양 */
export function SoundRow({
  kind,
  value,
  volume,
  repeat = 1,
  disabled,
  onChange,
}: {
  kind: BellKind;
  value: string;
  /** 0~100 — 미리 듣기 크기 */
  volume: number;
  /** 이어서 울리는 횟수 — 미리 듣기도 이만큼 울린다 */
  repeat?: number;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const label = kind === "start" ? "시작종 소리" : "끝종 소리";
  const owner = useId();
  const [playing, setPlaying] = useState(false);
  // 화면을 떠나면 듣던 소리를 멈춘다
  useEffect(() => () => stopPreviewChime(owner), [owner]);

  function toggle() {
    if (playing) return stopPreviewChime(owner);
    setPlaying(true);
    previewChime(owner, value, kind, volume / 100, repeat, () => setPlaying(false)).catch(() => {
      setPlaying(false);
      toast.error("소리를 내지 못했어요. 이 기기의 소리 출력을 확인해 주세요");
    });
  }

  return (
    <div className="flex flex-col gap-x2 px-x5 py-x3 sm:flex-row sm:items-center sm:justify-between sm:gap-x4">
      <div className="min-w-0">
        <p className="t4-medium text-fg-neutral">{label}</p>
        <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">{bellSound(value).description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-x2">
        <NativeSelect
          aria-label={label}
          value={bellSound(value).id}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          wrapperClassName="min-w-0 flex-1 sm:w-44 sm:flex-none"
          className="h-11 max-md:t5-regular"
        >
          {BELL_SOUND_GROUPS.map((g) => (
            <optgroup key={g.name} label={g.name}>
              {g.sounds.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
        <Button variant="ghost" className="min-w-24" aria-label={playing ? `${label} 멈추기` : `${label} 들어 보기`} onClick={toggle}>
          {playing ? <Square /> : <Volume2 />}
          {playing ? "멈추기" : "들어 보기"}
        </Button>
      </div>
    </div>
  );
}

/** 종 하나를 이어서 몇 번 울릴지 */
export function RepeatRow({ value, disabled, onChange }: { value: number; disabled?: boolean; onChange: (repeat: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-x4 px-x5 py-x3">
      <div className="min-w-0">
        <p className="t4-medium text-fg-neutral">반복</p>
        <p className="mt-x0_5 t3-regular text-fg-neutral-subtle">고른 종소리를 이어서 몇 번 울릴지 정해요. 시작종과 끝종에 똑같이 적용돼요.</p>
      </div>
      <NativeSelect
        aria-label="반복 횟수"
        value={String(cleanBellRepeat(value))}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        wrapperClassName="w-24 shrink-0"
        className="h-11 max-md:t5-regular"
      >
        {Array.from({ length: BELL_REPEAT_MAX }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n}번
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
