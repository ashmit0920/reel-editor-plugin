@echo off
rem Reel Studio launcher for Windows (cmd and PowerShell). Same order as scripts/rs:
rem %REEL_STUDIO_NODE%, our own Node in %USERPROFILE%\.reel-studio\runtime, then a system Node.
setlocal
set "HERE=%~dp0"
if defined REEL_STUDIO_RUNTIME (set "RT=%REEL_STUDIO_RUNTIME%") else (set "RT=%USERPROFILE%\.reel-studio\runtime")
if defined REEL_STUDIO_NODE if exist "%REEL_STUDIO_NODE%" (
  "%REEL_STUDIO_NODE%" "%HERE%rs.mjs" %*
  exit /b %ERRORLEVEL%
)
if exist "%RT%\node\node.exe" (
  "%RT%\node\node.exe" "%HERE%rs.mjs" %*
  exit /b %ERRORLEVEL%
)
where node >nul 2>nul
if %ERRORLEVEL%==0 (
  node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)" >nul 2>nul
  if not errorlevel 1 (
    node "%HERE%rs.mjs" %*
    exit /b %ERRORLEVEL%
  )
)
echo {"ok":false,"error":"Reel Studio needs a helper program that isn't installed yet, so let's run the setup.","code":"no_node","try_again":false}
exit /b 3