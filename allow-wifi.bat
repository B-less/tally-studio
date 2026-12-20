@echo off
:: Lets phones and tablets on your Wi-Fi reach this app through Windows Firewall.
:: It allows only this folder's .exe, and only devices on your own local network.
:: Windows asks for administrator permission once.
setlocal
set "APP=Tally Studio"
set "EXE=%~dp0TallyStudio.exe"

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Asking Windows for permission...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

if not exist "%EXE%" (
  echo Could not find "%EXE%". Keep this file in the same folder as the .exe.
  pause
  exit /b 1
)

netsh advfirewall firewall delete rule name="%APP%" >nul 2>&1
netsh advfirewall firewall add rule name="%APP%" dir=in action=allow program="%EXE%" enable=yes profile=any remoteip=localsubnet >nul
if %errorlevel% neq 0 (
  echo Windows Firewall did not accept the rule.
  pause
  exit /b 1
)
echo.
echo Done. Phones and tablets on your Wi-Fi can now reach %APP%.
echo To undo it: Windows Security, Firewall and network protection, Advanced settings, Inbound Rules, "%APP%".
echo.
pause
