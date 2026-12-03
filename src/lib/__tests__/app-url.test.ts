import { afterEach, expect, it, vi } from "vitest";

import { getAppUrl } from "@/lib/app-url";

afterEach(() => vi.unstubAllEnvs());

it("미리보기 배포는 운영 주소 변수가 있어도 자기 브랜치 주소를 쓴다", () => {
  vi.stubEnv("AUTH_URL", "https://khsb.vercel.app");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_BRANCH_URL", "khsb-git-staging-team.vercel.app");
  expect(getAppUrl()).toBe("https://khsb-git-staging-team.vercel.app");
});

it("운영 배포는 설정된 주소를 그대로 쓴다", () => {
  vi.stubEnv("AUTH_URL", "https://khsb.vercel.app");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_BRANCH_URL", "khsb-git-main-team.vercel.app");
  expect(getAppUrl()).toBe("https://khsb.vercel.app");
});
