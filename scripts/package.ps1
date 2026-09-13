$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -Raw -LiteralPath (Join-Path $repoRoot 'version.json') | ConvertFrom-Json).version
$dist = Join-Path $repoRoot 'dist'
$stage = Join-Path ([IO.Path]::GetTempPath()) "imagexpert-package-$version"
$tarPath = Join-Path $env:SystemRoot 'System32\tar.exe'

if (-not (Test-Path -LiteralPath $tarPath)) {
    throw "Windows bsdtar was not found at $tarPath"
}
if (Test-Path -LiteralPath $dist) {
    Remove-Item -LiteralPath $dist -Recurse -Force
}
New-Item -ItemType Directory -Path $dist | Out-Null
if (Test-Path -LiteralPath $stage) {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
New-Item -ItemType Directory -Path $stage | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'site\extension') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'site\assets') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'chrome') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'edge') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'firefox') -Force | Out-Null

$siteFiles = @(
    'CHANGELOG.md', 'ImageXpert.html', 'LICENSE', 'MediaHunter_Lite.user.js', 'README.md',
    'app-core.js', 'app.css', 'app.js', 'i18n.js', 'index.html', 'manifest.webmanifest', 'sw.js', 'version.json'
)
foreach ($file in $siteFiles) {
    Copy-Item -LiteralPath (Join-Path $repoRoot $file) -Destination (Join-Path $stage "site\$file")
}
Copy-Item -LiteralPath (Join-Path $repoRoot 'modules') -Destination (Join-Path $stage 'site\modules') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'icons') -Destination (Join-Path $stage 'site\icons') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'assets\marketing') -Destination (Join-Path $stage 'site\assets\marketing') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'assets\screenshots') -Destination (Join-Path $stage 'site\assets\screenshots') -Recurse
foreach ($file in @('background.js', 'manifest.json')) {
    Copy-Item -LiteralPath (Join-Path $repoRoot "extension\$file") -Destination (Join-Path $stage "site\extension\$file")
    Copy-Item -LiteralPath (Join-Path $repoRoot "extension\$file") -Destination (Join-Path $stage "chrome\$file")
    Copy-Item -LiteralPath (Join-Path $repoRoot "extension\$file") -Destination (Join-Path $stage "edge\$file")
}
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\manifest.firefox.json') -Destination (Join-Path $stage 'site\extension\manifest.firefox.json')
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\background.js') -Destination (Join-Path $stage 'firefox\background.js')
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\manifest.firefox.json') -Destination (Join-Path $stage 'firefox\manifest.json')
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\icons') -Destination (Join-Path $stage 'site\extension\icons') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\icons') -Destination (Join-Path $stage 'chrome\icons') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\icons') -Destination (Join-Path $stage 'edge\icons') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\icons') -Destination (Join-Path $stage 'firefox\icons') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\_locales') -Destination (Join-Path $stage 'site\extension\_locales') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\_locales') -Destination (Join-Path $stage 'chrome\_locales') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\_locales') -Destination (Join-Path $stage 'edge\_locales') -Recurse
Copy-Item -LiteralPath (Join-Path $repoRoot 'extension\_locales') -Destination (Join-Path $stage 'firefox\_locales') -Recurse

$siteArchive = Join-Path $dist "ImageXpert-v$version-site.zip"
$chromeArchive = Join-Path $dist "ImageXpert-Chrome-v$version.zip"
$edgeArchive = Join-Path $dist "ImageXpert-Edge-v$version.zip"
$firefoxArchive = Join-Path $dist "ImageXpert-Firefox-v$version.zip"

function New-PortableZip {
    param(
        [Parameter(Mandatory = $true)][string]$Source,
        [Parameter(Mandatory = $true)][string]$Destination
    )
    Push-Location -LiteralPath $Source
    try {
        & $tarPath -a -c -f $Destination *
        if ($LASTEXITCODE -ne 0) {
            throw "bsdtar failed while creating $Destination"
        }
    }
    finally {
        Pop-Location
    }
}

New-PortableZip -Source (Join-Path $stage 'site') -Destination $siteArchive
New-PortableZip -Source (Join-Path $stage 'chrome') -Destination $chromeArchive
New-PortableZip -Source (Join-Path $stage 'edge') -Destination $edgeArchive
New-PortableZip -Source (Join-Path $stage 'firefox') -Destination $firefoxArchive
Copy-Item -LiteralPath (Join-Path $repoRoot 'MediaHunter_Lite.user.js') -Destination (Join-Path $dist "MediaHunter-Lite-v$version.user.js")
Remove-Item -LiteralPath $stage -Recurse -Force
Write-Output "Created $siteArchive"
Write-Output "Created $chromeArchive"
Write-Output "Created $edgeArchive"
Write-Output "Created $firefoxArchive"
