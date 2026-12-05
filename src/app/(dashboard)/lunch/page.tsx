import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isStaff, isFullAccess } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { currentYearMonthKST } from "@/lib/online/month";
import { todayKST } from "@/lib/utils";
import { LunchAdmin } from "./_components/lunch-admin";
import { NOT_DEMO } from "@/lib/student-filters";

export const dynamic = "force-dynamic";

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default async function LunchAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ ym?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/sign-in");
  if (!isStaff(session.user.role)) redirect("/");

  const { ym: ymParam } = await searchParams;
  const ym = /^\d{4}-\d{2}$/.test(ymParam ?? "") ? ymParam! : currentYearMonthKST();

  const [menus, orders, changeRequests, students, setting] = await Promise.all([
    // 아래 props 매핑에 쓰는 컬럼만 select (include 는 전 컬럼)
    prisma.lunchMenu.findMany({
      orderBy: [{ date: "asc" }, { meal: "asc" }], // enum 선언 순서 = 중식 → 석식
      select: { id: true, date: true, meal: true, name: true, price: true, buffer: true, closed: true },
    }),
    prisma.lunchOrder.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        paidStatus: true,
        memo: true,
        depositClaimedAt: true,
        paidAt: true,
        student: { select: { id: true, name: true, grade: true, parentPhone: true } },
        items: {
          select: {
            id: true,
            menuId: true,
            price: true,
            received: true,
            menu: { select: { date: true, meal: true, name: true } },
          },
        },
      },
    }),
    prisma.lunchChangeRequest.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        message: true,
        reply: true,
        repliedByName: true,
        createdAt: true,
        repliedAt: true,
        student: { select: { name: true, grade: true } },
      },
    }),
    prisma.student.findMany({
      where: { ...NOT_DEMO, status: "ACTIVE" },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        grade: true,
        parentPhone: true,
        magicLinks: {
          where: { revokedAt: null, expiresAt: { gt: new Date() } },
          orderBy: { issuedAt: "desc" },
          take: 1,
          select: { token: true },
        },
      },
    }),
    prisma.lunchSetting.findUnique({ where: { id: "default" } }),
  ]);

  return (
    <LunchAdmin
      ym={ym}
      today={ymd(todayKST())}
      canIssueLinks={isFullAccess(session.user.role)}
      menus={menus.map((m) => ({
        id: m.id,
        date: ymd(m.date),
        meal: m.meal,
        name: m.name,
        price: m.price,
        buffer: m.buffer,
        closed: m.closed,
      }))}
      orders={orders.map((o) => ({
        id: o.id,
        studentId: o.student.id,
        studentName: o.student.name,
        grade: o.student.grade,
        parentPhone: o.student.parentPhone,
        paidStatus: o.paidStatus,
        memo: o.memo,
        depositClaimed: !!o.depositClaimedAt,
        paidAt: o.paidAt?.toISOString() ?? null,
        items: o.items.map((i) => ({
          id: i.id,
          menuId: i.menuId,
          date: ymd(i.menu.date),
          meal: i.menu.meal,
          name: i.menu.name,
          price: i.price,
          received: i.received,
        })),
      }))}
      students={students.map((s) => ({
        id: s.id,
        name: s.name,
        grade: s.grade,
        parentPhone: s.parentPhone,
        token: s.magicLinks[0]?.token ?? null,
      }))}
      changeRequests={changeRequests.map((c) => ({
        id: c.id,
        studentName: c.student.name,
        grade: c.student.grade,
        message: c.message,
        reply: c.reply,
        repliedByName: c.repliedByName,
        createdAt: c.createdAt.toISOString(),
        repliedAt: c.repliedAt?.toISOString() ?? null,
      }))}
      bankInfo={setting?.bankInfo ?? ""}
      guideText={setting?.guideText ?? ""}
    />
  );
}
