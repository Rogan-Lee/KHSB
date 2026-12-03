export const revalidate = 30;

import { prisma } from "@/lib/prisma";
import { parseSchool } from "@/lib/utils";
import { CalendarView } from "@/components/calendar/calendar-view";
import { fetchGoogleCalendarEvents } from "@/actions/google-calendar";
import { isGoogleCalendarConfigured, isOAuthAppConfigured } from "@/lib/google-calendar";
import { GoogleCalendarConnectButton } from "@/components/calendar/google-calendar-connect-button";
import { PageHeader } from "@/components/backoffice/ui";
import { requireDashboardSession } from "../_lib/page-guard";
import { NOT_DEMO } from "@/lib/student-filters";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ google_connected?: string; google_error?: string }>;
}) {
  const session = await requireDashboardSession();
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth() - 6, 1);
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 7, 0);

  const [events, schoolRows, studentRows] = await Promise.all([
    prisma.calendarEvent.findMany({
      where: { startDate: { gte: startOfMonth, lte: endOfMonth } },
      include: { student: { select: { id: true, name: true } } },
      orderBy: { startDate: "asc" },
    }),
    prisma.student.findMany({
      where: { ...NOT_DEMO, school: { not: null } },
      select: { school: true },
      distinct: ["school"],
    }),
    prisma.student.findMany({
      where: { ...NOT_DEMO, status: "ACTIVE" },
      select: { id: true, name: true, grade: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const isDirector = session?.user?.role === "DIRECTOR" || session?.user?.role === "SUPER_ADMIN";
  const googleConnected = await isGoogleCalendarConfigured();
  const oauthConfigured = isOAuthAppConfigured();

  const googleToken = googleConnected
    ? await prisma.googleCalendarToken.findUnique({ where: { id: "singleton" }, select: { connectedBy: true } })
    : null;

  const googleEvents = googleConnected
    ? await fetchGoogleCalendarEvents(startOfMonth, endOfMonth)
    : [];

  const schoolNames = [...new Set(schoolRows.map((s) => parseSchool(s.school!)).filter(Boolean))];
  const localGoogleIds = new Set(events.map((e) => e.googleEventId).filter(Boolean));
  const googleOnlyEvents = googleEvents.filter((e) => !localGoogleIds.has(e.googleEventId));

  const { google_connected, google_error } = await searchParams;

  return (
    <>
      <PageHeader
        title="캘린더"
        description="학교 시험·행사와 원생 개인 일정을 한곳에서 관리해요."
        actions={
          isDirector && oauthConfigured ? (
            <GoogleCalendarConnectButton
              connected={googleConnected}
              connectedBy={googleToken?.connectedBy ?? null}
              justConnected={google_connected === "true"}
              error={google_error}
            />
          ) : undefined
        }
      />
      <CalendarView
        initialEvents={events}
        schools={schoolNames}
        students={studentRows}
        googleEvents={googleOnlyEvents}
        googleCalendarConfigured={googleConnected}
      />
    </>
  );
}
