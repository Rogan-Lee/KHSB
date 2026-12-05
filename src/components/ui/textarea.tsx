import * as React from "react"
import { cn } from "@/lib/utils"
import { inputBaseClass } from "./input"

// SEED TextField Textarea(outline · medium) 규격.
// iOS 는 글자가 16px 보다 작은 입력칸에 포커스하면 화면을 확대한다 — 터치 기기에서는 t5(16px)로 키운다 (mobile-ui 규칙 4).
const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn("flex min-h-[82px] border-0 py-x2_5 leading-[1.6]", inputBaseClass, "pointer-coarse:t5-regular", className)}
        ref={ref}
        {...props}
      />
    )
  }
)
Textarea.displayName = "Textarea"

export { Textarea }
