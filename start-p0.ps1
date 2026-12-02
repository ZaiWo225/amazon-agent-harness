param(
    [switch]$PostgresPilot,
    [switch]$QuantityRehearsal,
    [ValidateRange(1, 65535)][int]$Port
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$profile = 'amazon-p0'
$defaultPort = 3081
$runtimeHome = '.harness-home'
if ($PostgresPilot -and $QuantityRehearsal) { throw 'Choose one rehearsal profile.' }
if (-not $QuantityRehearsal) { Remove-Item Env:AMAZON_QUANTITY_DATABASE_URL -ErrorAction SilentlyContinue }
if ($PostgresPilot) {
    if (-not $env:AMAZON_P1_DATABASE_URL) { throw 'Set AMAZON_P1_DATABASE_URL to an isolated test database.' }
    $profile = 'amazon-p1'
    $defaultPort = 3083
    $runtimeHome = 'test-results/p1-harness-home'
} else {
    Remove-Item Env:AMAZON_P1_DATABASE_URL -ErrorAction SilentlyContinue
}
if ($QuantityRehearsal) {
    if (-not $env:AMAZON_QUANTITY_DATABASE_URL -or -not $env:AMAZON_QUANTITY_SOURCE_SCHEMA) {
        throw 'Set AMAZON_QUANTITY_DATABASE_URL and AMAZON_QUANTITY_SOURCE_SCHEMA for the dedicated rehearsal.'
    }
    $profile = 'amazon-quantity'
    $defaultPort = 3085
    $runtimeHome = 'test-results/quantity-harness-home'
}
if (-not $PSBoundParameters.ContainsKey('Port')) { $Port = $defaultPort }
$env:DSH_HOME = Join-Path $PSScriptRoot $runtimeHome
$env:DSH_TELEMETRY_MODE = 'DISABLED'
$launcher = Join-Path $PSScriptRoot 'node_modules/.bin/dsh.cmd'
if (-not (Test-Path -LiteralPath $launcher)) {
    throw 'Run npm ci in this project first.'
}
if (-not (Test-Path -LiteralPath (Join-Path $env:DSH_HOME "profiles/$profile/package.json"))) {
    & $launcher --profile $profile --from-default-profile web --dump-config | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Profile initialization failed.' }
}
& $launcher --profile $profile --patch (Join-Path $PSScriptRoot 'probe.patch.yml') --no-open --port $port
exit $LASTEXITCODE
