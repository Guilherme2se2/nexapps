param([switch]$IncludeEnv)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$outputDir = Join-Path $root 'deploy'
[IO.Directory]::CreateDirectory($outputDir) | Out-Null
$output = Join-Path $outputDir $(if ($IncludeEnv) { 'nexpay-discloud-private.zip' } else { 'nexpay-discloud.zip' })
$files = @('discloud.config', 'package.json', 'package-lock.json', 'server.js', '.discloudignore')
foreach ($dir in @('public', 'src', 'bot')) {
  $files += Get-ChildItem (Join-Path $root $dir) -Recurse -File |
    Where-Object { $_.FullName -notmatch '[\\/](node_modules|\.git)[\\/]' -and $_.Name -ne '.env' } |
    ForEach-Object { $_.FullName.Substring($root.Length + 1) }
}
if ($IncludeEnv) {
  if (!(Test-Path (Join-Path $root '.env'))) { throw 'Arquivo .env ausente.' }
  $files += '.env'
}
Add-Type -AssemblyName System.IO.Compression
$stream = [IO.File]::Open($output, [IO.FileMode]::Create)
try {
  $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $false)
  try {
    foreach ($relative in $files) {
      $entry = $archive.CreateEntry(($relative -replace '\\', '/'), [IO.Compression.CompressionLevel]::Optimal)
      $inputStream = [IO.File]::OpenRead((Join-Path $root $relative))
      try {
        $entryStream = $entry.Open()
        try { $inputStream.CopyTo($entryStream) } finally { $entryStream.Dispose() }
      } finally { $inputStream.Dispose() }
    }
  } finally { $archive.Dispose() }
} finally { $stream.Dispose() }
Write-Output $output
