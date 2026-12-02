param(
    [switch]$PostgresPilot,
    [switch]$QuantityRehearsal,
    [switch]$LocalCatalog,
    [ValidateRange(1, 65535)][int]$Port
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$profile = 'amazon-p0'
$defaultPort = 3081
$runtimeHome = '.harness-home'
if (($PostgresPilot -and ($QuantityRehearsal -or $LocalCatalog)) -or ($QuantityRehearsal -and $LocalCatalog)) {
    throw 'Choose one workbench profile.'
}
if ($LocalCatalog) {
    $localCatalogRoot = Join-Path $PSScriptRoot 'data/local-catalog'
    $localCatalogConfig = Join-Path $localCatalogRoot 'config.json'
    if (-not (Test-Path -LiteralPath $localCatalogConfig -PathType Leaf)) {
        throw 'Set up data/local-catalog/config.json before starting the shared local catalog. See docs/DELIVERY.md.'
    }
    $catalog = Get-Content -LiteralPath $localCatalogConfig -Raw -Encoding UTF8 | ConvertFrom-Json
    $catalogPort = 0
    if (-not $catalog.databaseUrl -or $catalog.sourceSchema -notmatch '^amazon_stage_[a-f0-9]{24}$' -or
        -not [int]::TryParse($catalog.port, [ref]$catalogPort) -or $catalogPort -lt 1 -or $catalogPort -gt 65535) {
        throw 'The shared local catalog needs a database URL, seed schema and valid port in config.json.'
    }
    $env:AMAZON_QUANTITY_DATABASE_URL = $catalog.databaseUrl
    $env:AMAZON_QUANTITY_SOURCE_SCHEMA = $catalog.sourceSchema
    $env:AMAZON_LEGACY_BUNDLE_DIR = Join-Path $localCatalogRoot 'bundle'
    $catalogTerms = Join-Path $localCatalogRoot 'listing-terms.json'
    if (-not $env:AMAZON_LISTING_SKILL_TERMS_FILE -and (Test-Path -LiteralPath $catalogTerms -PathType Leaf)) {
        $env:AMAZON_LISTING_SKILL_TERMS_FILE = $catalogTerms
    }
    $QuantityRehearsal = $true
}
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
    if ($LocalCatalog) {
        $profile = 'amazon-local-catalog'
        $defaultPort = $catalogPort
        $runtimeHome = 'data/local-catalog/harness-home'
    }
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
