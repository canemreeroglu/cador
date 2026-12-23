@echo off
rem CADOR baslatici: sunuculari arka planda baslatir, arayuzu ayri pencerede acar.
cd /d "%~dp0"

rem Hafiza, ses izi ve tarayici profili: bu klasorun yaninda "veri" ve "tarayici"
rem varsa orada tutulur (D: surucusu), yoksa kullanici klasorunde.
set CADOR_BROWSER_DIR=%LOCALAPPDATA%\Cador
if exist "%~dp0..\veri\" for %%i in ("%~dp0..\veri") do set CADOR_HOME=%%~fi
if defined CADOR_HOME set JARVIS_WORKSPACE=%CADOR_HOME%\calisma
if exist "%~dp0..\tarayici\" for %%i in ("%~dp0..\tarayici") do set CADOR_BROWSER_DIR=%%~fi

rem --- Cador ayarlari ---------------------------------------------------------
rem Bilgisayarda islem yapabilsin (dosya, program, komut, mail gonderme).
set JARVIS_ALLOW_WRITES=1
rem claude.ai hesabinizdaki baglantilar (Gmail, Takvim, Drive) kullanilsin.
set JARVIS_ACCOUNT_CONNECTORS=1
rem Erisebilecegi yerler: bilgisayardaki tum suruculer. Sifre, anahtar ve tarayici
rem profili klasorleri her zaman kapalidir (bridge\policy.mjs).
set JARVIS_FILE_ROOTS=C:\
for %%d in (D E F G H) do if exist %%d:\ call set JARVIS_FILE_ROOTS=%%JARVIS_FILE_ROOTS%%,%%d:\
rem Internetsiz calisma dosyalari (yerel beyin ve konusma tanima).
if exist D:\ set CADOR_LOCAL_DIR=D:\Cador-Yerel
rem Hizli konusma tanima icin ipucu kelimeler; istediginiz adlari ekleyin.
rem set CADOR_WORDS=Hey Cador. Cador, hakedis, metraj, chiller, UPS, Outlook.
rem Acil numaralar Windows saat diliminden secilir; elle secmek icin: uz ya da tr.
rem set CADOR_COUNTRY=uz
rem Telefonla paylasilan dosyalar (C: dolmasin diye D: surucusunde).
if exist D:\ set CADOR_SHARE_DIR=D:\Cador-Paylasim
rem Hiz: ana asistan Sonnet 5.6 dusuk dusunme seviyesiyle, ajanlar Haiku 5.5 ile.
set JARVIS_MODEL=claude-sonnet-5-6
set JARVIS_EFFORT=low
set CADOR_AGENT_MODEL=claude-haiku-5-5
rem Kamera acik: "kameradan bak", "beni izle" gibi komutlar calisir.
rem Kapatmak isterseniz alttaki satiri  set JARVIS_DISABLE=camera  yapin.
set JARVIS_DISABLE=

rem Bagimliliklar yoksa bir kez kur.
if not exist "node_modules" (
  echo Ilk calistirma: bagimliliklar kuruluyor, birkac dakika surebilir...
  call npm install --no-fund --no-audit
)

rem Sunucular zaten calisiyorsa ikinci kez baslatma.
netstat -ano | findstr /r /c:":5173 .*LISTENING" >nul
if errorlevel 1 (
  start "Cador sunuculari - kapatmak icin bu pencereyi kapatin" /min cmd /c npm start
  powershell -NoProfile -Command "for($i=0;$i -lt 40;$i++){try{Invoke-WebRequest http://localhost:5173 -UseBasicParsing -TimeoutSec 2 | Out-Null; break}catch{Start-Sleep 1}}"
)

rem Ayri bir pencerede, kendi profiliyle ac. Ses ve mikrofon tiklamadan calissin diye
rem otomatik oynatma izni verilir; mikrofon izni ilk acilista bir kez sorulur.
rem Once Edge: Turkce dogal kadin sesi (Microsoft Emel) yalnizca Edge'de var.
set CADOR_FLAGS=--app=http://localhost:5173 --autoplay-policy=no-user-gesture-required --start-maximized --no-first-run --no-default-browser-check
set EDGE_DIR=%CADOR_BROWSER_DIR%\edge
set CHROME_DIR=%CADOR_BROWSER_DIR%\chrome
rem Mikrofon ve kamera iznini yalnizca Cador'un adresi icin kalici olarak ver.
node scripts\grant-media.mjs "%EDGE_DIR%"
node scripts\grant-media.mjs "%CHROME_DIR%"
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" %CADOR_FLAGS% --user-data-dir="%EDGE_DIR%"
  goto :eof
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" %CADOR_FLAGS% --user-data-dir="%EDGE_DIR%"
  goto :eof
)
set CADOR_FLAGS=%CADOR_FLAGS% --user-data-dir="%CHROME_DIR%"
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" %CADOR_FLAGS%
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" %CADOR_FLAGS%
) else if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" (
  start "" "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" %CADOR_FLAGS%
) else (
  start "" msedge %CADOR_FLAGS%
)
