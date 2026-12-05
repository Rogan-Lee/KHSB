import Image from "next/image";
import { cn } from "@/lib/utils";

/** 먼저 응대하는 캐릭터(강한이) 얼굴 — 답하는 이름은 설정에서 바꿔도 얼굴은 같다. 크기는 className(size-*)으로 */
export function MascotAvatar({ className }: { className?: string }) {
  return (
    <Image
      src="/ganghani.png"
      alt=""
      width={96}
      height={96}
      className={cn("size-x8 shrink-0 rounded-full", className)}
    />
  );
}
