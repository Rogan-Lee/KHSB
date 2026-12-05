import { PageHeader } from "@/components/backoffice/ui";
import { getAppUrl } from "@/lib/app-url";
import { loadBellDevice } from "@/lib/bell-device";
import { isStaff } from "@/lib/roles";
import { requireDashboardSession } from "../_lib/page-guard";
import { BellBoard } from "./_components/bell-board";
import { DeviceBell } from "./_components/device-bell";

export const dynamic = "force-dynamic";

export default async function BellPage() {
  await requireDashboardSession(isStaff);
  const device = await loadBellDevice();

  return (
    <div>
      <PageHeader
        title="교시 종소리"
        description="교시가 시작할 때와 끝날 때 종을 울려요. PC 한 대에 맡겨 두거나, 이 화면을 켜 둔 기기에서 울릴 수 있어요."
      />
      <div className="flex flex-col gap-x6">
        <DeviceBell {...device} appUrl={getAppUrl()} />
        <BellBoard deviceOn={device.settings.connected && device.settings.enabled} />
      </div>
    </div>
  );
}
