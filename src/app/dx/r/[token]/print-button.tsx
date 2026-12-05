"use client";

import { ActionButton } from "seed-design/ui/action-button";

export function PrintButton() {
  return (
    <ActionButton type="button" variant="neutralWeak" className="print:hidden" onClick={() => window.print()}>
      인쇄하기
    </ActionButton>
  );
}
