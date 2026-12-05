import { describe, expect, it } from "vitest";

import { bellInstallCommand, bellInstallerCmd } from "@/lib/bell-installer";

const origin = "https://admin.example.com";
const token = "srmbell_AbC-123_xyz0AbC-123_xyz0";

describe("교시 종소리 설치 파일(.cmd)", () => {
  const cmd = bellInstallerCmd(origin, token);
  const lines = cmd.split("\r\n");

  it("ASCII 만 쓰고 줄 끝은 CRLF 다 (.cmd 는 옛 코드 페이지로 읽혀 한글이 깨진다)", () => {
    expect(/^[\x00-\x7f]*$/.test(cmd)).toBe(true);
    expect(cmd.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(lines[0]).toBe("@echo off");
    expect(lines.at(-2)).toBe("pause"); // 결과를 읽을 수 있게 창을 붙잡는다
  });

  it("PowerShell 명령은 큰따옴표 한 쌍으로만 감싸고, 안에는 cmd 가 해석하는 글자가 없다", () => {
    const line = lines.find((l) => l.startsWith("powershell "))!;
    const inner = line.slice(line.indexOf('"') + 1, line.lastIndexOf('"'));
    expect(line.endsWith('"')).toBe(true);
    expect(inner).not.toMatch(/["%^]/);
    expect(inner).toContain(`$env:SRM_URL='${origin}'`);
    expect(inner).toContain(`$env:SRM_BELL_TOKEN='${token}'`);
    expect(inner).toContain("/access-agent/bell-install.ps1");
    expect(inner).toContain("Tls12"); // 옛 윈도우 10 에서도 https 로 받게
    expect(inner).toContain(bellInstallCommand(origin, token));
  });

  it("주소나 토큰에 이상한 글자가 있으면 만들지 않는다", () => {
    expect(() => bellInstallerCmd(`https://a.com'; calc; '`, token)).toThrow();
    expect(() => bellInstallerCmd("https://a.com/%PATH%", token)).toThrow();
    expect(() => bellInstallerCmd(origin, 'srmbell_"&calc')).toThrow();
    expect(() => bellInstallerCmd("http://localhost:3007", token)).not.toThrow();
  });
});
