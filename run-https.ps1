param(
    [ipaddress]$LanIp,
    [switch]$SetupOnly
)

$ErrorActionPreference = 'Stop'
if (!$LanIp) {
    $adapter = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
        Where-Object {
            $_.OperationalStatus -eq 'Up' -and
            $_.NetworkInterfaceType -in @('Wireless80211', 'Ethernet') -and
            ($_.GetIPProperties().GatewayAddresses | Where-Object {
                $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.IPAddressToString -ne '0.0.0.0'
            })
        } | Sort-Object { $_.NetworkInterfaceType -ne 'Wireless80211' } | Select-Object -First 1
    if ($adapter) {
        $address = $adapter.GetIPProperties().UnicastAddresses | Where-Object {
            $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.IPAddressToString -notlike '169.254.*'
        } | Select-Object -First 1
        if ($address) { $LanIp = $address.Address }
    }
    if (!$LanIp) { throw 'Could not detect a LAN IPv4 address. Pass -LanIp followed by the PC address.' }
}
if ($LanIp.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
    throw 'Enter the LAN IPv4 address of this PC.'
}

$openssl = Join-Path (Split-Path (Split-Path $PSScriptRoot)) 'apache\bin\openssl.exe'
if (!(Test-Path -LiteralPath $openssl)) {
    $openssl = (Get-Command openssl -ErrorAction Stop).Source
}

# Keep certificate keys outside the XAMPP document root.
$tlsDir = Join-Path ([System.IO.Path]::GetTempPath()) 'f1-dashboard-tls'
$null = New-Item -ItemType Directory -Force -Path $tlsDir
$caKey = Join-Path $tlsDir 'dashboard-ca.key'
$caCert = Join-Path $tlsDir 'dashboard-ca.crt'
$config = Join-Path $tlsDir 'openssl.cnf'
$serverKey = Join-Path $tlsDir "server-$LanIp.key"
$request = Join-Path $tlsDir "server-$LanIp.csr"
$serverCert = Join-Path $tlsDir "server-$LanIp.crt"
$pfx = Join-Path $tlsDir "server-$LanIp.pfx"

@"
[req]
distinguished_name = dn
[dn]
[ca]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
[server]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:$LanIp,IP:127.0.0.1,DNS:localhost
"@ | Set-Content -LiteralPath $config -Encoding ascii

function Invoke-OpenSsl {
    & $openssl @args
    if ($LASTEXITCODE -ne 0) { throw 'OpenSSL could not finish configuring HTTPS.' }
}

if (!(Test-Path -LiteralPath $caKey) -and !(Test-Path -LiteralPath $caCert)) {
    Invoke-OpenSsl req -config $config -extensions ca -x509 -newkey rsa:3072 -nodes -days 1095 -subj '/CN=F1 Dashboard Local CA' -keyout $caKey -out $caCert
}
if (!(Test-Path -LiteralPath $caKey) -or !(Test-Path -LiteralPath $caCert)) {
    throw "The CA certificate and key must both be present in $tlsDir."
}

$renew = !(Test-Path -LiteralPath $serverCert) -or !(Test-Path -LiteralPath $pfx)
if (!$renew) {
    & $openssl x509 -checkend 604800 -noout -in $serverCert | Out-Null
    $renew = $LASTEXITCODE -ne 0
}
if ($renew) {
    Invoke-OpenSsl req -config $config -new -newkey rsa:2048 -nodes -subj "/CN=$LanIp" -keyout $serverKey -out $request
    Invoke-OpenSsl x509 -req -in $request -CA $caCert -CAkey $caKey -CAcreateserial -days 365 -extfile $config -extensions server -out $serverCert
    Invoke-OpenSsl pkcs12 -export -inkey $serverKey -in $serverCert -certfile $caCert -out $pfx -passout 'pass:'
}
Invoke-OpenSsl verify -CAfile $caCert -verify_ip $LanIp $serverCert

Write-Host "Dashboard  https://${LanIp}:3000"
Write-Host "Android CA certificate  $caCert"
if ($SetupOnly) { return }

$env:F1_DASHBOARD_TLS_PFX = $pfx
Remove-Item Env:F1_DASHBOARD_TLS_PASSPHRASE -ErrorAction SilentlyContinue
Push-Location $PSScriptRoot
try {
    node --max-old-space-size=4096 server.js
} finally {
    Pop-Location
}
