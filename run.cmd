@echo off
rem Windows: start Docker, the Velxio sensor and the desktop app. Add --no-sensor for the app only.
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org & exit /b 1)
node "%~dp0run-windows.mjs" %*
