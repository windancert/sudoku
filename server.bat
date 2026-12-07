@echo off
rem Serve this folder at http://localhost:8000 and open it in the browser.
cd /d "%~dp0"
set PORT=8000
if not "%1"=="" set PORT=%1
start "" http://localhost:%PORT%/
python -m http.server %PORT%
