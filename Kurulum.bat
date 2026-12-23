@echo off
chcp 65001 >nul
title CADOR Kurulum
cd /d "%~dp0"
echo.
echo  ==============================================
echo     CADOR - Kisisel Sesli Asistan - Kurulum
echo  ==============================================
echo.
echo  Bu pencere Cador'u bu bilgisayara kurar. Adimlar:
echo   1) Node.js     (yoksa kurulur)
echo   2) Git         (yoksa kurulur; Cador'un komut calistirmasi icin)
echo   3) Claude Code (Cador'un beyni) ve hesabinizla giris
echo   4) Cador'un kutuphaneleri
echo   5) Masaustu ve Windows acilisi kisayollari
echo.
echo  Bir sozlesme sorusu cikarsa okuyup kabul etmek size aittir (Y).
echo.
pause

rem --- 1) Node.js --------------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [1/5] Node.js kuruluyor...
  winget install --id OpenJS.NodeJS.LTS -e
  set "PATH=%PATH%;%ProgramFiles%\nodejs;%APPDATA%\npm"
) else (
  echo [1/5] Node.js zaten kurulu.
)
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js bulunamadi. Bu pencereyi kapatip Kurulum.bat'i yeniden calistirin.
  pause
  exit /b 1
)

rem --- 2) Git ------------------------------------------------------------------
where git >nul 2>nul
if errorlevel 1 (
  echo.
  echo [2/5] Git kuruluyor...
  winget install --id Git.Git -e
) else (
  echo [2/5] Git zaten kurulu.
)

rem --- 3) Claude Code ve giris -------------------------------------------------
echo.
echo [3/5] Claude Code kuruluyor...
call npm install -g @anthropic-ai/claude-code --no-fund --no-audit
set "PATH=%PATH%;%APPDATA%\npm"
call claude.cmd auth status >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Simdi tarayicida Claude hesabinizla giris yapin. Bitince bu pencereye donun.
  call claude.cmd auth login
) else (
  echo  Claude hesabina zaten giris yapilmis.
)

rem --- 4) Kutuphaneler ---------------------------------------------------------
echo.
echo [4/5] Cador kutuphaneleri kuruluyor (birkac dakika surebilir)...
call npm install --no-fund --no-audit
if errorlevel 1 (
  echo  Kutuphaneler kurulamadi. Internet baglantinizi kontrol edip tekrar deneyin.
  pause
  exit /b 1
)

rem --- 5) Kisayollar -----------------------------------------------------------
echo.
echo [5/5] Kisayollar olusturuluyor...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-cador-shortcuts.ps1"

echo.
echo  ==============================================
echo   Kurulum tamam. Cador simdi aciliyor.
echo   Bundan sonra masaustundeki "Cador" simgesini
echo   kullanin; Windows acilinca kendiliginden baslar.
echo  ==============================================
echo.
start "" "%~dp0Cador.bat"
timeout /t 8 >nul
