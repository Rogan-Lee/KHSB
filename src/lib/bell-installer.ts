// 교시 종소리 설치 파일(.cmd) — 터미널을 열지 않고 내려받아 두 번 눌러 설치한다.
// 안에서 하는 일은 설치 명령 한 줄(public/access-agent/bell-install.ps1 을 받아 실행)이 전부다.
// 서버를 거치지 않고 대시보드 화면이 만든다 — 토큰은 방금 발급받은 화면에만 있다.

/** 받는 파일 이름. 한글 이름은 압축·메신저를 거치며 깨질 수 있어 영문으로 둔다 */
export const BELL_INSTALLER_FILENAME = "bell-setup.cmd";

/** 터미널에 붙여 넣는 설치 명령 (PowerShell) */
export function bellInstallCommand(origin: string, token: string): string {
  return `$env:SRM_URL='${origin}'; $env:SRM_BELL_TOKEN='${token}'; iex ([Text.Encoding]::UTF8.GetString((New-Object Net.WebClient).DownloadData($env:SRM_URL + '/access-agent/bell-install.ps1')))`;
}

/**
 * 설치 파일 내용.
 * - 글자는 ASCII 만 쓴다: .cmd 는 PC 의 옛 코드 페이지(한국어 윈도우는 CP949)로 읽혀 한글이 깨진다.
 *   한글 안내는 내려받은 설치 스크립트(UTF-8 로 직접 풀어 실행)가 보여 준다.
 * - 줄 끝은 CRLF, 명령 안에는 큰따옴표·퍼센트 기호를 쓰지 않는다(cmd 가 해석한다).
 * - 끝의 pause 는 결과를 읽을 수 있게 창을 붙잡아 둔다.
 */
export function bellInstallerCmd(origin: string, token: string): string {
  // cmd·PowerShell 이 특별하게 읽는 글자가 주소·토큰에 섞이면 만들지 않는다
  if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(origin)) throw new Error("대시보드 주소가 올바르지 않습니다");
  if (!/^srmbell_[A-Za-z0-9_-]+$/.test(token)) throw new Error("토큰이 올바르지 않습니다");
  const command = `[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; ${bellInstallCommand(origin, token)}`;
  return [
    "@echo off",
    "title Bell Setup",
    "rem Period bell installer for this PC. Double-click to run. You can delete this file after setup.",
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "${command}"`,
    "echo.",
    "pause",
    "",
  ].join("\r\n");
}
