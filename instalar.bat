@echo off
setlocal
cd /d "%~dp0"
echo === Instalando o Sky Monitor ===
if not exist server.py (
 echo Rode este arquivo de dentro da pasta do Sky Monitor.
 goto erro
)
if exist ".venv\Scripts\python.exe" goto componentes
call :criarAmbiente && goto componentes
rem Sem Python: instala sozinho pelo winget (vem no Windows 10 e 11).
echo Python nao encontrado. Instalando o Python 3.12 (pode levar alguns minutos)...
winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements || goto semPython
call :criarAmbiente || goto semPython

:componentes
echo [1/4] Baixando componentes...
.venv\Scripts\python.exe -m pip install --disable-pip-version-check -q -r requirements.txt "pywebview>=5,<7" || goto erro

echo [2/4] Ligando o inicio automatico com o Windows...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar-com-windows.ps1" || goto erro

echo [3/4] Criando o atalho Sky Studio na area de trabalho...
powershell -NoProfile -Command "$w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'),'Sky Studio.lnk')); $s.TargetPath=(Join-Path (Get-Location) '.venv\Scripts\pythonw.exe'); $s.Arguments=([char]34 + (Join-Path (Get-Location) 'desktop.pyw') + [char]34); $s.WorkingDirectory=(Get-Location).Path; $s.IconLocation=(Join-Path (Get-Location) 'assets\brand\icone.ico'); $s.Description='Sky Studio'; $s.Save()"

echo [4/4] Liberando o celular no firewall (o Windows vai pedir permissao)...
powershell -NoProfile -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"%~dp0firewall.ps1\"'"
if errorlevel 1 echo Firewall nao configurado. Rode firewall.ps1 como administrador depois.

start "" ".venv\Scripts\pythonw.exe" "%~dp0servidor.pyw"
echo.
echo Pronto! O Sky Monitor ja esta rodando e vai abrir sozinho sempre que o Windows ligar.
echo Abrindo o Sky Studio: siga a aba Primeiros passos.
timeout /t 3 >nul
start "" ".venv\Scripts\pythonw.exe" "%~dp0desktop.pyw"
pause
exit /b 0

:criarAmbiente
py -3 -m venv .venv 2>nul && exit /b 0
"%LOCALAPPDATA%\Programs\Python\Launcher\py.exe" -3 -m venv .venv 2>nul && exit /b 0
"%LOCALAPPDATA%\Programs\Python\Python312\python.exe" -m venv .venv 2>nul && exit /b 0
exit /b 1

:semPython
echo Nao foi possivel instalar o Python sozinho. Instale o Python 3.11+ em https://www.python.org/downloads/
echo e marque "Add python.exe to PATH". Depois rode este arquivo de novo.
:erro
echo Falha na instalacao.
pause
exit /b 1
