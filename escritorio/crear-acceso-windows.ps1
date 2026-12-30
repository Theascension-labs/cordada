# Crea en tu Escritorio el acceso directo "Cordada", con el icono de Cordada, que abre Hub.cmd.
# Se lanza con doble clic en "Crear acceso directo (Windows).cmd". Se puede repetir: rehace el acceso.
# (Sin tildes a proposito: PowerShell 5 lee mal los .ps1 en UTF-8 sin BOM.)
$ErrorActionPreference = 'Stop'
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $aqui
$escritorio = [Environment]::GetFolderPath('Desktop')
$ws = New-Object -ComObject WScript.Shell
$acceso = $ws.CreateShortcut((Join-Path $escritorio 'Cordada.lnk'))
$acceso.TargetPath = Join-Path $repo 'Hub.cmd'
$acceso.WorkingDirectory = $repo
$acceso.IconLocation = (Join-Path $aqui 'Cordada.ico') + ',0'
$acceso.Description = 'Cordada, el tablero del equipo'
$acceso.Save()
Write-Host 'Listo: el acceso directo Cordada esta en tu Escritorio.'
