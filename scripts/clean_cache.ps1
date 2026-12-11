param(
    [switch]$DryRun,
    [switch]$Startup
)

$ErrorActionPreference = 'SilentlyContinue'
$root = (Get-Location).Path
$driveLetter = (Split-Path -Qualifier $root).TrimEnd(':')
$freeBefore = (Get-PSDrive -Name $driveLetter).Free

if (-not $Startup) {
    Write-Host "========================================================"
    Write-Host "  FreeVideo - Очистка кэша и временных файлов"
    Write-Host "========================================================"
    Write-Host ""
    Write-Host "Папка проекта: $root"
    if ($DryRun) { Write-Host "[РЕЖИМ ПРОВЕРКИ: файлы не удаляются]" }
    Write-Host ""
} else {
    Write-Host "[CleanCache] Очистка временных файлов и кэша..."
}

function Fast-RemoveDir([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { return }
    cmd /c "rmdir /s /q `"$path`"" 2>$null
    if (Test-Path -LiteralPath $path) {
        Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$cleaned = New-Object System.Collections.Generic.List[string]

# Collect active preview directories once (*/video.artifacts under FreeVideo outputs)
$outFvRoot = Join-Path $root 'SwarmUI\dlbackend\comfy\ComfyUI\output\FreeVideo'
$activePreviewRuns = @()
if (Test-Path -LiteralPath $outFvRoot) {
    $activePreviewRuns = @(Get-ChildItem -LiteralPath $outFvRoot -Directory -Force | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}$' } | ForEach-Object {
        Get-ChildItem -LiteralPath $_.FullName -Directory -Force | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'video.artifacts') }
    })
}

# 1. Cached merged LoRA combinations in prepared/*/int8-convrot/vdn-online-lora-*
#    (NEVER touches sibling 'cache' base model, and preserves caches still referenced by active previews!)
$keepLoraDirs = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
foreach ($runDir in $activePreviewRuns) {
    $reqJson = Join-Path $runDir.FullName 'video.request.json'
    if (Test-Path -LiteralPath $reqJson) {
        try {
            $req = Get-Content -LiteralPath $reqJson -Raw -Encoding UTF8 | ConvertFrom-Json
            foreach ($f in @($req.preview.upscale_reads.files)) {
                if ($f -match 'vdn-online-lora-[0-9a-f]+') {
                    $loraRoot = $f -replace '\\blocks\\.*$',''
                    [void]$keepLoraDirs.Add([System.IO.Path]::GetFullPath($loraRoot))
                }
            }
        } catch {}
    }
}
$prepRoot = Join-Path $root 'prepared'
if (Test-Path -LiteralPath $prepRoot) {
    $loraDirs = @(Get-ChildItem -LiteralPath $prepRoot -Directory -Force | ForEach-Object {
        $int8 = Join-Path $_.FullName 'int8-convrot'
        if (Test-Path -LiteralPath $int8) {
            Get-ChildItem -LiteralPath $int8 -Directory -Filter 'vdn-online-lora-*' -Force | Where-Object {
                -not $keepLoraDirs.Contains([System.IO.Path]::GetFullPath($_.FullName))
            }
        }
    })
    if ($loraDirs.Count -gt 0) {
        if (-not $DryRun) {
            foreach ($d in $loraDirs) { Fast-RemoveDir $d.FullName }
        }
        $cleaned.Add("prepared/.../vdn-online-lora-* ($($loraDirs.Count) папок)")
    }
}

# 2. ComfyUI uploaded input copies (SwarmUI/dlbackend/comfy/ComfyUI/input/freevideo)
#    NEVER touched during -Startup (projects & previews keep their reference/first/last files here).
#    In manual Clean_Cache.bat mode, preserve every file referenced by any saved project or active preview,
#    and only prune unreferenced orphan files older than 24 hours.
$comfyInputFv = Join-Path $root 'SwarmUI\dlbackend\comfy\ComfyUI\input\freevideo'
if (-not $Startup -and (Test-Path -LiteralPath $comfyInputFv)) {
    $keepPaths = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    $comfyInputRoot = Join-Path $root 'SwarmUI\dlbackend\comfy\ComfyUI\input'
    $projectRoots = @(
        (Join-Path $root 'SwarmUI\dlbackend\comfy\ComfyUI\output\FreeVideo\.editor\projects'),
        (Join-Path $root 'output\FreeVideo\.editor\projects')
    )
    foreach ($projectsRoot in $projectRoots) {
        if (Test-Path -LiteralPath $projectsRoot) {
            foreach ($projFile in @(Get-ChildItem -LiteralPath $projectsRoot -Filter 'project.json' -Recurse -File -Force)) {
                try {
                    $proj = Get-Content -LiteralPath $projFile.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
                    $rawAssets = $proj.settings.media_assets
                    if ($rawAssets) {
                        $rows = if ($rawAssets -is [string]) { $rawAssets | ConvertFrom-Json } else { $rawAssets }
                        foreach ($row in @($rows)) {
                            if ($row.file) {
                                $fullAsset = [System.IO.Path]::GetFullPath((Join-Path $comfyInputRoot ($row.file -replace '/', '\')))
                                [void]$keepPaths.Add($fullAsset)
                            }
                        }
                    }
                } catch {}
            }
        }
    }
    $wfDir = Join-Path $root 'SwarmUI\dlbackend\comfy\ComfyUI\user\default\workflows'
    if (Test-Path -LiteralPath $wfDir) {
        foreach ($wf in @(Get-ChildItem -LiteralPath $wfDir -Filter '*.json' -File -Force)) {
            try {
                $wfText = Get-Content -LiteralPath $wf.FullName -Raw -Encoding UTF8
                foreach ($m in [regex]::Matches($wfText, 'freevideo/[0-9a-f]{32}/[^"\\]+')) {
                    $fullWfAsset = [System.IO.Path]::GetFullPath((Join-Path $comfyInputRoot ($m.Value -replace '/', '\')))
                    [void]$keepPaths.Add($fullWfAsset)
                }
            } catch {}
        }
    }
    # Also protect files referenced by previews that still have video.artifacts for Second pass
    foreach ($runDir in $activePreviewRuns) {
        $mj = Join-Path $runDir.FullName 'media.json'
        if (Test-Path -LiteralPath $mj) {
            try {
                $m = Get-Content -LiteralPath $mj -Raw -Encoding UTF8 | ConvertFrom-Json
                foreach ($k in @('first', 'last')) {
                    if ($m.$k) { [void]$keepPaths.Add([System.IO.Path]::GetFullPath($m.$k)) }
                }
                foreach ($r in @($m.references)) {
                    if ($r.path) { [void]$keepPaths.Add([System.IO.Path]::GetFullPath($r.path)) }
                }
            } catch {}
        }
    }
    $cutoff = (Get-Date).AddHours(-24)
    $removedOrphans = 0
    foreach ($f in @(Get-ChildItem -LiteralPath $comfyInputFv -Recurse -File -Force)) {
        $fullPath = [System.IO.Path]::GetFullPath($f.FullName)
        if ($keepPaths.Contains($fullPath)) { continue }
        if ($f.LastWriteTime -gt $cutoff -and ($f.FullName -notlike '*\extracted_frames\*')) { continue }
        $removedOrphans++
        if (-not $DryRun) { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue }
    }
    if (-not $DryRun) {
        foreach ($d in @(Get-ChildItem -LiteralPath $comfyInputFv -Recurse -Directory -Force | Sort-Object FullName -Descending)) {
            if (-not (Get-ChildItem -LiteralPath $d.FullName -Force | Select-Object -First 1)) {
                Remove-Item -LiteralPath $d.FullName -Force -ErrorAction SilentlyContinue
            }
        }
    }
    if ($removedOrphans -gt 0) {
        $cleaned.Add("ComfyUI\input\freevideo ($removedOrphans осиротевших файлов)")
    }
}

# 3. Standard safe cache & temp directories (keep parent dir)
$targets = @(
    'downloads',
    'input-cache',
    'cache\pip',
    'wheels',
    'build',
    'dist',
    'tmp',
    'setup-runs',
    'prompt-vlm-runs',
    'logs',
    'SwarmUI\dlbackend\comfy\ComfyUI\temp'
)

foreach ($t in $targets) {
    $full = Join-Path $root $t
    if (Test-Path -LiteralPath $full) {
        $hasItems = (Get-ChildItem -LiteralPath $full -Force | Select-Object -First 1)
        if ($hasItems) {
            if (-not $DryRun) {
                Fast-RemoveDir $full
                New-Item -ItemType Directory -Path $full -Force | Out-Null
            }
            $cleaned.Add($t)
        }
    }
}

# 4. Temporary precompile-* directories and SwarmUI unused build backups / legacy comfyui env
foreach ($p in @(Get-ChildItem -LiteralPath $root -Directory -Filter 'precompile-*' -Force)) {
    if (-not $DryRun) { Fast-RemoveDir $p.FullName }
    $cleaned.Add($p.Name)
}

foreach ($relDir in @('SwarmUI\src\bin\Debug', 'SwarmUI\src\bin\live_release_backup')) {
    $full = Join-Path $root $relDir
    if (Test-Path -LiteralPath $full) {
        if (-not $DryRun) { Fast-RemoveDir $full }
        $cleaned.Add($relDir)
    }
}

$envsRoot = Join-Path $root 'envs'
if (Test-Path -LiteralPath $envsRoot) {
    foreach ($d in @(Get-ChildItem -LiteralPath $envsRoot -Directory -Filter 'comfyui-*' -Force)) {
        if (-not $DryRun) { Fast-RemoveDir $d.FullName }
        $cleaned.Add("envs\$($d.Name)")
    }
}

# 5. Temporary root log/report files and one-off unused patch/inspect scripts
$junkFiles = @(
    'precompile.log',
    'prompt-vlm-report.json',
    'resource-history.sqlite3',
    'scripts\configure_paths.py',
    'scripts\fix_extra_paths.py',
    'scripts\fix_model_folder.py',
    'scripts\generate_lora_report.py',
    'scripts\inspect_gguf.py',
    'scripts\inspect_lora.py',
    'scripts\patch_comfy_backend.py',
    'scripts\patch_comfy_bridge.py',
    'scripts\patch_studio_stop.py',
    'scripts\patch_swarmui.py',
    'scripts\patch_swarmui_hide_video.py',
    'scripts\rescue_and_clean_videos.py'
)
foreach ($f in $junkFiles) {
    $full = Join-Path $root $f
    if (Test-Path -LiteralPath $full) {
        if (-not $DryRun) { Remove-Item -LiteralPath $full -Force }
        $cleaned.Add($f)
    }
}

# 6. __pycache__ in root and freevideo_engine
$pycFound = $false
foreach ($base in @($root, (Join-Path $root 'freevideo_engine'))) {
    if (Test-Path -LiteralPath $base) {
        $dirs = if ($base -eq $root) {
            @(Get-ChildItem -LiteralPath $base -Directory -Filter '__pycache__' -Force)
        } else {
            @(Get-ChildItem -LiteralPath $base -Recurse -Directory -Filter '__pycache__' -Force)
        }
        foreach ($d in $dirs) {
            $pycFound = $true
            if (-not $DryRun) { Fast-RemoveDir $d.FullName }
        }
    }
}
if ($pycFound) { $cleaned.Add('__pycache__') }

$freeAfter = (Get-PSDrive -Name $driveLetter).Free
$realFreedBytes = [math]::Max([int64]0, $freeAfter - $freeBefore)

if ($cleaned.Count -gt 0) {
    foreach ($item in $cleaned) {
        Write-Host "  [OK] $item"
    }
} else {
    Write-Host "  [OK] Кэш уже чист."
}

if (-not $DryRun) {
    if ($Startup) {
        Write-Host ("[CleanCache] Готово! Реально освобождено на диске {0}: {1:N2} МБ ({2:N2} ГБ)" -f $driveLetter, ($realFreedBytes / 1MB), ($realFreedBytes / 1GB))
        Write-Host ""
    } else {
        Write-Host ""
        Write-Host "========================================================"
        Write-Host ("Готово! Реально освобождено на диске {0}: {1:N2} МБ ({2:N2} ГБ)" -f $driveLetter, ($realFreedBytes / 1MB), ($realFreedBytes / 1GB))
        Write-Host "========================================================"
    }
} else {
    Write-Host ""
    Write-Host "[DryRun] Проверка завершена, файлы не удалялись."
}
