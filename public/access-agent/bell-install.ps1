# 교시 종소리 한 번에 설치 — 윈도우 10 · 11. 관리자 권한이 필요 없다 (일반 PowerShell 에서 실행).
#
#   $env:SRM_URL='https://<대시보드>'; $env:SRM_BELL_TOKEN='srmbell_…'; iex ([Text.Encoding]::UTF8.GetString((New-Object Net.WebClient).DownloadData("$env:SRM_URL/access-agent/bell-install.ps1")))
#
# 하는 일: ① 토큰·서버 확인 ② 전용 node.exe 와 종소리 프로그램(bell.mjs)을 이 사용자 폴더에 설치
#          ③ 바탕화면에 "교시 종소리" 바로가기 ④ 윈도우에 로그인할 때 저절로 켜지게 시작프로그램 등록
#          ⑤ 지금 한 번 켜고 시작종을 울려 본다
# 다시 실행해도 된다 (새 버전으로 바꿀 때). 그때는 SRM_BELL_TOKEN 을 주지 않아도 지난번 값을 쓴다.
# 지우려면: 바탕화면·시작프로그램의 "교시 종소리" 바로가기와 %LOCALAPPDATA%\srm-bell 폴더를 지운다.
#
# 윈도우 PowerShell 5.1 에서도 돌도록 새 문법(?:, ?? 등)을 쓰지 않는다.
# iex 로 실행되므로 exit 를 쓰지 않는다 (쓰면 사용자의 PowerShell 창이 닫힌다) — 실패는 throw 로 알리고 맨 아래에서 받는다.

function Install-SrmBell {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # 진행 막대가 PowerShell 5.1 의 다운로드를 매우 느리게 만든다
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  } catch { }

  function Say([string]$message) {
    Write-Host ''
    Write-Host "==> $message" -ForegroundColor Cyan
  }

  # HTTP 상태 코드만 돌려준다 (오류 응답도 숫자로, 연결 실패는 0)
  function Get-HttpStatus([string]$url, [hashtable]$headers) {
    try {
      $res = Invoke-WebRequest -Uri $url -Headers $headers -UseBasicParsing -TimeoutSec 20 -MaximumRedirection 0
      return [int]$res.StatusCode
    } catch {
      if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }
      return 0
    }
  }

  # 윈도우 PowerShell 5.1 에는 $IsWindows 가 없다. SRM_INSTALL_TEST 는 다른 OS 에서 흐름만 점검할 때 쓴다.
  $onWindows = ($PSVersionTable.PSEdition -ne 'Core') -or $IsWindows
  if (-not $onWindows -and -not $env:SRM_INSTALL_TEST) { throw '윈도우용 설치 스크립트입니다.' }

  $dir = "$($env:SRM_INSTALL_DIR)"
  if (-not $dir) { $dir = Join-Path $env:LOCALAPPDATA 'srm-bell' }
  $envFile = Join-Path $dir '.env'
  $srmUrl = "$($env:SRM_URL)".TrimEnd('/')
  $token = "$($env:SRM_BELL_TOKEN)"
  # 다시 실행(업데이트): 주지 않은 값은 지난번에 적어 둔 것을 쓴다
  if ((-not $srmUrl -or -not $token) -and (Test-Path $envFile)) {
    foreach ($line in Get-Content $envFile) {
      if (-not $srmUrl -and $line -match '^SRM_URL=(.*)$') { $srmUrl = $Matches[1].Trim().TrimEnd('/') }
      if (-not $token -and $line -match '^SRM_BELL_TOKEN=(.*)$') { $token = $Matches[1].Trim() }
    }
  }
  if (-not $srmUrl -or -not $token) {
    throw 'SRM_URL 과 SRM_BELL_TOKEN 이 필요합니다. 대시보드 > 운영 > 교시 종소리에서 만든 설치 명령을 그대로 붙여 넣어 주세요.'
  }

  # ── ① 토큰·서버 확인 — 틀렸으면 아무것도 건드리기 전에 멈춘다 ───────────────
  Say '서버 연결과 토큰 확인'
  $code = Get-HttpStatus "$srmUrl/api/access-agent/bell" @{ Authorization = "Bearer $token" }
  if ($code -eq 401) { throw '토큰이 맞지 않습니다. 대시보드 > 운영 > 교시 종소리에서 설치 명령을 다시 만들어 주세요.' }
  if ($code -eq 0) { throw "서버($srmUrl)에 연결하지 못했습니다. 이 PC 의 인터넷 연결과 주소를 확인해 주세요." }
  if ($code -ne 200) { throw "서버가 $code 로 응답했습니다. 대시보드에 교시 종소리 기능이 배포돼 있는지 확인해 주세요." }

  # ── ② 프로그램 설치 ────────────────────────────────────────────────────
  Say '종소리 프로그램 설치'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  if ($onWindows) {
    # 돌고 있던 종소리 프로그램을 내린다 (새 파일로 다시 띄우기 위해)
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -like '*bell.mjs*' } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    # 전용 node.exe 를 둔다 — PC 에 Node.js 를 따로 설치하지 않는다
    $node = Join-Path $dir 'node.exe'
    if (-not (Test-Path $node)) {
      $nodeArch = 'x64'
      if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { $nodeArch = 'arm64' }
      Invoke-WebRequest -Uri "https://nodejs.org/dist/latest-v22.x/win-$nodeArch/node.exe" -OutFile $node -UseBasicParsing
    }
  } else {
    $node = (Get-Command node).Source
  }
  $bellFile = Join-Path $dir 'bell.mjs'
  Invoke-WebRequest -Uri "$srmUrl/access-agent/bell.mjs" -OutFile "$bellFile.new" -UseBasicParsing
  Move-Item -Force "$bellFile.new" $bellFile
  [IO.File]::WriteAllText($envFile, "SRM_URL=$srmUrl`nSRM_BELL_TOKEN=$token`n", (New-Object Text.UTF8Encoding $false))

  # ── ③④ 바로가기: 바탕화면(눌러서 켜고 소리 확인) · 시작프로그램(로그인할 때 저절로 켜짐) ──
  if ($onWindows) {
    Say '바탕화면 바로가기와 자동 실행 등록'
    $shell = New-Object -ComObject WScript.Shell
    $name = '교시 종소리.lnk'

    $desktop = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) $name))
    $desktop.TargetPath = $node
    $desktop.Arguments = "`"$bellFile`" --check"
    $desktop.WorkingDirectory = $dir
    $desktop.Description = '교시 종소리를 켜고 시작종을 한 번 울려 스피커를 확인합니다'
    $desktop.Save()

    $startup = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) $name))
    $startup.TargetPath = $node
    $startup.Arguments = "`"$bellFile`" --start"
    $startup.WorkingDirectory = $dir
    $startup.WindowStyle = 7 # 최소화 — 뒤에서 켜 두고 바로 닫히는 창이 눈에 띄지 않게
    $startup.Description = '윈도우에 로그인할 때 교시 종소리를 켭니다'
    $startup.Save()
  }

  # ── ⑤ 지금 켜고 시작종을 한 번 울려 본다 ─────────────────────────────────
  Say '지금 켜고 시작종 울려 보기'
  & $node $bellFile --check
  $heard = ($LASTEXITCODE -eq 0)

  Write-Host ''
  Write-Host '설치가 끝났습니다.' -ForegroundColor Green
  Write-Host ''
  if (-not $heard) {
    Write-Host '  시작종을 울리지 못했습니다. 스피커 연결과 윈도우의 기본 출력 장치를 확인한 뒤 바탕화면의 "교시 종소리"를 눌러 보세요.' -ForegroundColor Yellow
    Write-Host ''
  }
  Write-Host '  쓰는 법'
  Write-Host '   · PC 를 켜고 로그인하면 종소리가 저절로 켜집니다.'
  Write-Host '   · 바탕화면의 "교시 종소리"를 누르면 시작종이 한 번 울립니다. 문 열 때 스피커 확인용으로 눌러 주세요.'
  Write-Host '   · 켜고 끄기와 음량은 대시보드 > 운영 > 교시 종소리에서 합니다. 거기서 켜야 교시마다 울립니다.'
  Write-Host ''
  Write-Host '  알아 둘 것'
  Write-Host '   · 스피커(유선·블루투스)를 윈도우의 기본 출력 장치로 골라 두세요. 블루투스는 한 번 연결해 두면 됩니다.'
  Write-Host '   · PC 가 꺼져 있거나 로그아웃돼 있으면 울리지 않습니다. 화면 잠금 상태에서는 울립니다.'
  Write-Host "   · 기록: $(Join-Path (Join-Path $dir 'data') 'bell.log')"
}

try {
  Install-SrmBell
} catch {
  Write-Host ''
  Write-Host "[설치 중단] $($_.Exception.Message)" -ForegroundColor Red
}
