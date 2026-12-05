import { PageHeader } from "@/components/backoffice/ui";
import { isStaff } from "@/lib/roles";
import { requireDashboardSession } from "../_lib/page-guard";
import { BellBoard } from "./_components/bell-board";

export default async function BellPage() {
  await requireDashboardSession(isStaff);

  return (
    <div>
      <PageHeader
        title="교시 종소리"
        description="스피커에 연결한 기기에서 이 화면을 켜 두면 교시가 시작할 때와 끝날 때 종이 울려요."
      />
      <BellBoard />
    </div>
  );
}
