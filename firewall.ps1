# Execute como administrador na rede domestica de perfil Privado.
if (-not (Get-NetFirewallRule -DisplayName 'Sky Monitor LAN' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'Sky Monitor LAN' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8765 -Profile Private -RemoteAddress LocalSubnet
}
Remove-NetFirewallRule -DisplayName 'Sky Monitor Gestos HTTPS' -ErrorAction SilentlyContinue
