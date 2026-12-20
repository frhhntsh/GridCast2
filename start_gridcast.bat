@echo off
title GridCast
cd /d "%~dp0"
set PY=
where py >nul 2>nul && set PY=py -3
if not defined PY where python >nul 2>nul && set PY=python
if not defined PY (
  echo Python was not found. Install Python 3 from https://www.python.org/downloads/ ^(tick "Add Python to PATH"^) and try again.
  pause
  exit /b 1
)
%PY% -c "import numpy, xgboost" >nul 2>nul
if errorlevel 1 (
  echo Installing XGBoost ^(first time only, needs internet^)...
  %PY% -m pip install --user -r server\requirements.txt || echo Could not install XGBoost. GridCast will still start and use its built-in backup model.
)
echo GridCast is starting at http://localhost:8000  ^(clean start: any previously saved building is forgotten^)
echo Keep this window open while you present. Press Ctrl+C to stop.
start "" cmd /c "timeout /t 2 >nul & start http://localhost:8000/?fresh"
%PY% server\gridcast_server.py --port 8000
echo.
echo The server stopped. If you saw 'Address already in use', GridCast is already running on port 8000 - close that window first.
pause
