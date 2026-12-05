import type { CSSProperties } from "react";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { IntakeDone, IntakeForm } from "./intake-form";

// 입시 진단 — 상담 전 입력 링크. 학생·학부모가 로그인 없이 열어 한 번 제출한다.
// 주소의 토큰이 곧 인증이라 토큰이 밖으로 새지 않게 한다 (/bill 과 같은 방식):
//  · referrer 를 끄고 검색 색인을 막는다
//  · 링크 미리보기(OG)에는 학생 이름을 넣지 않는다
//  · 페이지를 여는 것만으로는 아무 것도 바뀌지 않는다

export const dynamic = "force-dynamic";
// 제출한 뒤 진단서 초안(AI)을 응답 뒤에 만든다 (submitIntake 의 after)
export const maxDuration = 60;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#FFFFFF",
};

export const metadata: Metadata = {
  title: { absolute: "상담 전 입력 · 강한선배" },
  description: "입시 상담 전에 희망 대학과 성적을 적는 페이지입니다.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  openGraph: {
    type: "website",
    siteName: "강한선배",
    title: "상담 전 입력",
    description: "상담 전에 희망 대학과 성적을 적어 주세요.",
    locale: "ko_KR",
  },
};

const SHELL_STYLE = { paddingBottom: "calc(env(safe-area-inset-bottom) + 24px)" } as CSSProperties;

export default async function IntakePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // 화면에 필요한 값만 읽는다 — 내부 id 는 브라우저로 보내지 않는다
  const diagnosis = await prisma.admissionDiagnosis.findUnique({
    where: { token },
    select: { name: true, grade: true, submittedAt: true },
  });
  if (!diagnosis) notFound();

  return (
    <div data-portal data-seed-color-mode="light-only" className="min-h-dvh bg-bg-layer-default" style={SHELL_STYLE}>
      <header style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-x14 max-w-[480px] items-center gap-x2 px-x5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/portal-icon.svg" alt="" className="size-x7 rounded-r2" />
          <span className="t7-bold text-fg-neutral">강한선배</span>
        </div>
      </header>
      <main className="mx-auto max-w-[480px] px-x5 pt-x4">
        {diagnosis.submittedAt ? (
          <IntakeDone />
        ) : (
          <IntakeForm token={token} name={diagnosis.name} grade={diagnosis.grade} />
        )}
      </main>
    </div>
  );
}
