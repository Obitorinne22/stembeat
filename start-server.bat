@echo off
rem StemBeat: starts the track-splitting server on this Windows PC (CPU, no GPU needed).
rem The phone app finds it by itself while `npx expo start` runs on the same PC and Wi-Fi.
chcp 65001 >nul
cd /d "%~dp0backend"

py -3.13 --version >nul 2>nul
if errorlevel 1 (
  echo [StemBeat] Ставлю Python 3.13...
  winget install -e --id Python.Python.3.13 --accept-source-agreements --accept-package-agreements
  echo [StemBeat] Python установлен. Закрой это окно и запусти start-server.bat ещё раз.
  pause
  exit /b 0
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo [StemBeat] Ставлю ffmpeg...
  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
  echo [StemBeat] ffmpeg установлен. Закрой это окно и запусти start-server.bat ещё раз.
  pause
  exit /b 0
)

if not exist .venv\Scripts\python.exe (
  echo [StemBeat] Первый запуск: готовлю окружение, это 5-10 минут...
  py -3.13 -m venv .venv || goto :fail
)
if not exist .venv\installed.txt (
  .venv\Scripts\python -m pip install --upgrade pip || goto :fail
  .venv\Scripts\python -m pip install -r requirements.txt || goto :fail
  echo ok> .venv\installed.txt
)

set STEMBEAT_DEVICE=cpu
echo.
echo [StemBeat] Сервер запущен. Не закрывай это окно, пока пользуешься приложением.
echo [StemBeat] Если Windows спросит про доступ к сети, нажми «Разрешить».
echo.
.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
pause
exit /b 0

:fail
echo [StemBeat] Что-то пошло не так. Пришли скриншот этого окна.
pause
exit /b 1
