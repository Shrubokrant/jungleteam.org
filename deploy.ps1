$key = "$env:USERPROFILE\.ssh\id_ed25519"
$server = "root@204.168.245.80"
$remote = "/var/www/jungleteam"
$here = $PSScriptRoot

Write-Host "Deploying to jungleteam.org..." -ForegroundColor Cyan

scp -i $key "$here\index.html" "${server}:${remote}/index.html"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload index.html"; exit 1 }

scp -i $key "$here\about.html" "${server}:${remote}/about.html"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload about.html"; exit 1 }

scp -i $key "$here\demos\index.html" "${server}:${remote}/demos/index.html"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload demos/index.html"; exit 1 }

# Per-plugin demo pages. Only index.html is sent, so the WebGL builds in demos/<id>/ are never touched.
ssh -i $key $server "mkdir -p ${remote}/demos/octoputs ${remote}/demos/reactoad"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to create demos/octoputs/ or demos/reactoad/"; exit 1 }

scp -i $key "$here\demos\octoputs\index.html" "${server}:${remote}/demos/octoputs/index.html"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload demos/octoputs/index.html"; exit 1 }

scp -i $key "$here\demos\reactoad\index.html" "${server}:${remote}/demos/reactoad/index.html"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload demos/reactoad/index.html"; exit 1 }

# Upload the whole img folder into the remote root (overwrites img/* reliably on Windows;
# the "img\." form silently skips files here).
scp -i $key -r "$here\img" "${server}:${remote}/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload img/"; exit 1 }

# Animated foliage frame assets
scp -i $key "$here\foliage.css" "${server}:${remote}/foliage.css"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload foliage.css"; exit 1 }

scp -i $key "$here\foliage.js" "${server}:${remote}/foliage.js"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload foliage.js"; exit 1 }

scp -i $key -r "$here\foliage" "${server}:${remote}/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload foliage/"; exit 1 }

# Changelog pages and the editor's What's New feed. Both folders are generated in the Jungle dev
# repo (python Tools/changelog/changelog.py publish-web); do not edit them here.
scp -i $key -r "$here\changelog" "${server}:${remote}/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload changelog/"; exit 1 }

scp -i $key -r "$here\news" "${server}:${remote}/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload news/"; exit 1 }

# Octoputs AI movement cost benchmark page and its clips.
ssh -i $key $server "mkdir -p ${remote}/octoputs/benchmark"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to create octoputs/benchmark/"; exit 1 }

scp -i $key "$here\octoputs\benchmark\index.html" "$here\octoputs\benchmark\mascot.png" "${server}:${remote}/octoputs/benchmark/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload octoputs/benchmark/index.html and mascot.png"; exit 1 }

scp -i $key -r "$here\octoputs\benchmark\clips" "$here\octoputs\benchmark\editor" "${server}:${remote}/octoputs/benchmark/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload octoputs/benchmark/clips and editor"; exit 1 }

# Benchmarks index (links to each plugin's benchmark page).
ssh -i $key $server "mkdir -p ${remote}/benchmarks"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to create benchmarks/"; exit 1 }

scp -i $key "$here\benchmarks\index.html" "${server}:${remote}/benchmarks/index.html"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload benchmarks/index.html"; exit 1 }

scp -i $key "$here\privacy.html" "$here\tos.html" "${server}:${remote}/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload privacy.html and tos.html"; exit 1 }

# Plugin pages.
ssh -i $key $server "mkdir -p ${remote}/octoputs ${remote}/grabbit ${remote}/monkey"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to create the plugin page folders"; exit 1 }

foreach ($plugin in "octoputs", "grabbit", "monkey") {
    scp -i $key "$here\$plugin\index.html" "${server}:${remote}/$plugin/index.html"
    if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload $plugin/index.html"; exit 1 }
}

scp -i $key "$here\plugin.css" "$here\robots.txt" "$here\sitemap.xml" "$here\llms.txt" "${server}:${remote}/"
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to upload plugin.css, robots.txt, sitemap.xml and llms.txt"; exit 1 }

Write-Host "Done. https://jungleteam.org" -ForegroundColor Green
