@echo off
rem ===== Gammaland one-click push: commit all changes and push to YOUR GitHub repo =====
rem Put this file in the project folder (the one that contains .git), then double-click it.
cd /d "%~dp0"

set TARGET=https://github.com/rjian-collab/FRC-10034Gammaland-Web.git

git --version >nul 2>&1
if errorlevel 1 goto NOGIT
if not exist ".git" goto NOREPO

rem --- Make sure "origin" points to your own repo ---
set CURRENT=
for /f "delims=" %%u in ('git remote get-url origin 2^>nul') do set CURRENT=%%u
if "%CURRENT%"=="" goto ADDREMOTE
if /i "%CURRENT%"=="%TARGET%" goto REMOTEOK
echo.
echo Old origin: %CURRENT%
echo Changing origin to: %TARGET%
git remote set-url origin %TARGET%
goto REMOTEOK

:ADDREMOTE
echo.
echo Adding origin: %TARGET%
git remote add origin %TARGET%

:REMOTEOK
for /f %%b in ('git branch --show-current') do set BRANCH=%%b
echo.
echo Current branch: %BRANCH%
echo Pushing to: %TARGET%

if /i "%BRANCH%"=="main" goto WARNMAIN
goto CONTINUE

:WARNMAIN
echo.
echo [WARNING] You are on the main branch! Better to use a new branch.
set /p OK=Really push to main? Type Y to continue, anything else to cancel: 
if /i not "%OK%"=="Y" goto CANCEL

:CONTINUE
echo.
echo ----- Changed files -----
git status --short
echo -------------------------
echo.
echo Type a short description of this change (Chinese is OK).
echo Press Enter alone to use the date. Please do not use special symbols or quotes in it.
set /p MSG=Description: 
if "%MSG%"=="" set MSG=update %date% %time%

git add -A
git commit -m "%MSG%"
echo.
echo Pushing to GitHub...
git push -u origin %BRANCH%
if errorlevel 1 goto FAIL
echo.
echo [DONE] Pushed to branch %BRANCH% of your repo.
goto END

:FAIL
echo.
echo [FAILED] Push did not work. Copy the messages above and send them to Claude.
echo.
echo If you see 403 or "Permission denied", Windows may still remember the OLD GitHub account:
echo   1. Open Start menu, search "Credential Manager" (Windows credentials).
echo   2. Remove every entry that starts with git:https://github.com
echo   3. Double-click this file again and sign in with the account rjian-collab.
goto END

:NOGIT
echo [ERROR] Git not found. Please install it: https://git-scm.com
goto END

:NOREPO
echo [ERROR] This is not a project folder. Put this file inside the project folder.
goto END

:CANCEL
echo Cancelled.

:END
echo.
pause
