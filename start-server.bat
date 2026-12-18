@echo off
rem StemBeat: starts the track-splitting server on this Windows PC (NVIDIA GPU when there is one, otherwise CPU).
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
rem installed.txt is a copy of the requirements last installed: a new library after an update gets installed too.
fc /b requirements.txt .venv\installed.txt >nul 2>nul
if errorlevel 1 (
  echo [StemBeat] Ставлю библиотеки сервера...
  .venv\Scripts\python -m pip install --upgrade pip || goto :fail
  .venv\Scripts\python -m pip install -r requirements.txt || goto :fail
  copy /y requirements.txt .venv\installed.txt >nul
)

rem NVIDIA card: swap in the CUDA build of PyTorch once, splitting gets several times faster.
where nvidia-smi >nul 2>nul
if not errorlevel 1 if not exist .venv\cuda.txt (
  echo [StemBeat] Нашёл видеокарту NVIDIA, ставлю PyTorch для неё ^(около 2.5 ГБ^)...
  .venv\Scripts\python -m pip install --force-reinstall --no-deps torch==2.7.0+cu126 torchaudio==2.7.0+cu126 --index-url https://download.pytorch.org/whl/cu126 && echo ok> .venv\cuda.txt
)

rem Download the Demucs model now, not in the middle of the first track.
.venv\Scripts\python -c "from demucs.pretrained import get_model; get_model('htdemucs')" || goto :fail

rem Local PC processing is a development-only guest mode; cloud API always requires Supabase auth.
set STEMBEAT_CLOUD=
set STEMBEAT_AUTH_DISABLED=1
set STEMBEAT_DEVICE=auto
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
