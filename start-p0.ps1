$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:DSH_HOME = Join-Path $PSScriptRoot '.harness-home'
$env:DSH_TELEMETRY_MODE = 'DISABLED'
$launcher = Join-Path $PSScriptRoot 'node_modules/.bin/dsh.cmd'
if (-not (Test-Path -LiteralPath $launcher)) {
    throw 'Run npm ci in this project first.'
}
if (-not (Test-Path -LiteralPath (Join-Path $env:DSH_HOME 'profiles/amazon-p0/package.json'))) {
    & $launcher --profile amazon-p0 --from-default-profile web --dump-config | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Profile initialization failed.' }
}
& $launcher --profile amazon-p0 --patch (Join-Path $PSScriptRoot 'probe.patch.yml') --no-open --port 3081
exit $LASTEXITCODE
