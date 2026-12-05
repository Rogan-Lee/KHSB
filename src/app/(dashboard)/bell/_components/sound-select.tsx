"use client";

import { Volume2 } from "lucide-react";
import { toast } from "sonner";

import { NativeSelect } from "@/components/admin/native-select";
import { Button } from "@/components/ui/button";
import { BELL_SOUND_GROUPS, bellSound, type BellKind } from "@/lib/bell-sounds";

import { previewChime } from "./chime";

/** 종소리 음원 고르기 + 이 브라우저에서 미리 듣기. 한 줄(설정 행) 모양 */
export function SoundRow({
  kind,
  value,
  volume,
  disabled,
  onChange,
}: {
  kind: BellKind;
  value: string;
  /** 0~100 — 미리 듣기 크기 */
  volume: number;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const label = kind === "start" ? "시작종 소리" : "끝종 소리";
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
        <Button
          variant="ghost"
          aria-label={`${label} 들어 보기`}
          onClick={() =>
            previewChime(value, kind, volume / 100).catch(() => toast.error("소리를 내지 못했어요. 이 기기의 소리 출력을 확인해 주세요"))
          }
        >
          <Volume2 />
          들어 보기
        </Button>
      </div>
    </div>
  );
}
