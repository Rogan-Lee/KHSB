"use client";

import { useState } from "react";
import { SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DirectInstructionForm, type InstructionStudentOption } from "./instruction-panel";

/** 학부모 요청 없이 학생을 골라 바로 전달 — 페이지 머리 버튼 + 대화 상자 */
export function DirectDeliveryDialog({ students }: { students: InstructionStudentOption[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary">
          <SendHorizontal aria-hidden />
          바로 전달
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>바로 전달</DialogTitle>
          <DialogDescription>학부모 요청 없이 학생에게 바로 전달해요. 전달한 글은 바로 전달 탭에 모여요.</DialogDescription>
        </DialogHeader>
        <DirectInstructionForm students={students} onSent={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
