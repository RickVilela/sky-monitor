param([switch]$Remover)
# Registra o servidor do Sky Monitor para iniciar sozinho quando voce entra no Windows.
# O servidor roda na sua sessao para conseguir captar o audio do Windows.
$root = $PSScriptRoot
$startup = [Environment]::GetFolderPath('Startup')
$path = Join-Path $startup 'Sky Monitor.lnk'
if ($Remover) { Remove-Item $path -ErrorAction SilentlyContinue; exit 0 }
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
$link.TargetPath = Join-Path $root '.venv\Scripts\pythonw.exe'
$link.Arguments = '"' + (Join-Path $root 'servidor.pyw') + '"'
$link.WorkingDirectory = $root
$link.Description = 'Servidor do Sky Monitor'
$link.IconLocation = Join-Path $root 'assets\brand\icone.ico'
$link.Save()
