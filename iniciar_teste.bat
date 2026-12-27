@echo off
cd /d "%~dp0"
start "Arena Bumper 3D - Server" cmd /k "cd /d "%~dp0server" && npm start"
start "Arena Bumper 3D - Client" cmd /k "cd /d "%~dp0client" && npm run dev"
