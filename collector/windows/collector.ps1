# Windows PowerShell 5.1 or PowerShell 7. Preview never reads credentials or writes state.
param(
    [string]$ProjectsDir,
    [ValidateRange(1, 730000)][int]$Days = 7,
    [switch]$Full,
    [switch]$Preview,
    [switch]$Json
)

$ErrorActionPreference = 'Stop'

# Shared with the installer. Never use DNS to decide whether HTTP is safe.
function Get-UploadEndpoint($Config) {
    if ($Config.token -isnot [string] -or $Config.token -notmatch '\A[!-~]+\z') {
        throw 'Missing or invalid install token.'
    }
    $url = $Config.url
    $uri = $null
    if ($url -isnot [string] -or $url -notmatch '\A[!-~]+\z' -or $url -match '[\\?#]' -or
        -not [uri]::TryCreate($url, [UriKind]::Absolute, [ref]$uri) -or $uri.Port -le 0 -or
        $url -notmatch '\Ahttps?://([a-z0-9.-]+|\[[0-9a-f:]+\])(?::[0-9]+)?(?:/|\z)') {
        throw 'Expected an HTTP(S) dashboard URL without credentials, query or fragment.'
    }
    $server = $Matches[1]
    if ($uri.Scheme -eq 'http' -and $server -ne 'localhost') {
        $lan = $false
        if ($uri.HostNameType -eq 'IPv4' -and $server -match '\A(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3}\z') {
            $bytes = [ipaddress]::Parse($server).GetAddressBytes()
            $lan = $bytes[0] -in 10, 127 -or ($bytes[0] -eq 192 -and $bytes[1] -eq 168) -or
                ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31)
        } elseif ($uri.HostNameType -eq 'IPv6') {
            $ip = [ipaddress]::Parse($uri.DnsSafeHost)
            $lan = $ip.Equals([ipaddress]::IPv6Loopback) -or ($ip.GetAddressBytes()[0] -band 254) -eq 252
        }
        if (-not $lan) { throw 'HTTP requires localhost or a numeric LAN/loopback address. Otherwise use HTTPS.' }
    }
    return [uri]($url.TrimEnd('/') + '/api/ingest/samples')
}

# The installer dot-sources the embedded script solely to validate the configuration.
if ($MyInvocation.InvocationName -eq '.') { return }

function Get-Digest([string]$Text) {
    $hash = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text))
    return [BitConverter]::ToString($hash).Replace('-', '').ToLowerInvariant()
}

function Add-Sample($Row, [string]$FallbackSession) {
    if ($Row.type -isnot [string] -or $Row.type -cne 'assistant') { return }
    $message = $Row.message
    if ($message -isnot [pscustomobject] -or $message.usage -isnot [pscustomobject] -or
        $message.id -isnot [string] -or [string]::IsNullOrWhiteSpace($message.id)) { return }

    $model = $message.model
    if ($null -ne $model -and ($model -isnot [string] -or $model -notmatch '\A[ -~]{0,100}\z')) { return }
    if ([string]::IsNullOrWhiteSpace($model)) { $model = 'unknown' }
    $model = $model.Trim()
    if ($model -ceq '<synthetic>') { return }
    $session = $Row.sessionId
    if ($null -ne $session -and $session -isnot [string]) { return }
    if ([string]::IsNullOrWhiteSpace($session)) { $session = $FallbackSession }

    # Some versions of ConvertFrom-Json automatically convert ISO strings to DateTime.
    $stamp = $Row.timestamp
    if ($stamp -is [datetime] -and $stamp.Kind -ne [DateTimeKind]::Unspecified) {
        $utc = $stamp.ToUniversalTime()
    } elseif ($stamp -is [string] -and $stamp -cmatch '\A\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)\z') {
        $parsed = [DateTimeOffset]::MinValue
        if (-not [DateTimeOffset]::TryParse($stamp, $culture, [Globalization.DateTimeStyles]::None, [ref]$parsed)) { return }
        $utc = $parsed.UtcDateTime
    } else { return }
    if ($utc -lt $start -or $utc -gt $end) { return }

    $counts = @{}
    foreach ($name in $fields.Keys) {
        $property = $message.usage.PSObject.Properties[$fields[$name]]
        $value = 0
        if ($null -ne $property) { $value = $property.Value }
        if (($value -isnot [long] -and $value -isnot [int]) -or $value -lt 0 -or $value -gt 9007199254740991) { return }
        $counts[$name] = [long]$value
    }

    # Construct an allowlisted record, never serialize any part of the transcript itself.
    $key = Get-Digest $message.id
    $time = $utc.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", $culture)
    $current = $samples[$key]
    if ($null -eq $current) {
        $samples[$key] = [pscustomobject]@{
            sampleKey = $key
            occurredAt = $time
            model = $model
            sessionKey = Get-Digest $session
            inputTokens = $counts.inputTokens
            outputTokens = $counts.outputTokens
            cacheReadTokens = $counts.cacheReadTokens
            cacheWriteTokens = $counts.cacheWriteTokens
        }
    } else {
        if ($time -lt $current.occurredAt) { $current.occurredAt = $time }
        if ($current.model -ceq 'unknown') { $current.model = $model }
        foreach ($name in $fields.Keys) {
            $current.$name = [Math]::Max($current.$name, $counts[$name])
        }
    }
}

function Read-PreviousFiles {
    if ($Preview -or $Json -or $Full -or -not [IO.File]::Exists($statePath)) { return @{} }
    try {
        $state = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($statePath))
        if ($state.days -ne $Days -or $state.files -isnot [pscustomobject]) { return @{} }
        $files = @{}
        foreach ($entry in $state.files.PSObject.Properties) {
            $item = $entry.Value
            if ($entry.Name -cnotmatch '\A[0-9a-f]{64}\z' -or $item -isnot [pscustomobject] -or
                ($item.size -isnot [long] -and $item.size -isnot [int]) -or $item.size -lt 0 -or
                ($item.mtime -isnot [long] -and $item.mtime -isnot [int])) { return @{} }
            $files[$entry.Name] = $item
        }
        return $files
    } catch { return @{} }
}

function Read-Transcript($File) {
    $key = Get-Digest $File.FullName
    # Snapshot before opening so an append during this run is picked up next time.
    $fingerprint = @{ size = $File.Length; mtime = $File.LastWriteTimeUtc.Ticks }
    $old = $previous[$key]
    if ($null -eq $old -or $old.size -ne $fingerprint.size -or $old.mtime -ne $fingerprint.mtime) {
        try {
            $stream = [IO.File]::Open($File.FullName, 'Open', 'Read', 'ReadWrite')
        } catch [IO.FileNotFoundException] { return }
        $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::UTF8)
        try {
            while ($null -ne ($line = $reader.ReadLine())) {
                if ($line -notmatch '^\s*\{' -or $line.Contains([char]0xfffd)) { continue }
                try { $row = ConvertFrom-Json -InputObject $line @jsonOptions } catch { continue }
                Add-Sample $row $File.BaseName
            }
        } finally { $reader.Dispose() }
    }
    $nextFiles[$key] = $fingerprint
}

function Read-Projects([string]$Directory) {
    # Do not descend into junctions or follow symbolic links, including on PS 5.1.
    $entries = Get-ChildItem -LiteralPath $Directory -Force -Attributes '!ReparsePoint' | Sort-Object -Property @('PSIsContainer', 'Name')
    foreach ($entry in $entries) {
        if ($entry.PSIsContainer) { Read-Projects $entry.FullName }
        elseif ($entry.Name -clike '*.jsonl') { Read-Transcript $entry }
    }
}

function Send-Samples([object[]]$BatchSamples) {
    Add-Type -AssemblyName System.Net.Http
    if ($PSVersionTable.PSVersion.Major -eq 5) {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    }
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseProxy = $false
    $handler.UseCookies = $false
    $client = [Net.Http.HttpClient]::new($handler)
    try {
        $client.Timeout = [TimeSpan]::FromSeconds(30)
        $client.DefaultRequestHeaders.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $config.token)
        $target = [UriBuilder]::new($endpoint)
        $local = $endpoint.Scheme -eq 'http' -and $endpoint.Host -eq 'localhost'
        if ($local) { $client.DefaultRequestHeaders.Host = $endpoint.Authority }
        for ($i = 0; $i -lt $BatchSamples.Count; $i += 500) {
            $last = [Math]::Min($i + 499, $BatchSamples.Count - 1)
            $body = ConvertTo-Json -InputObject @{ samples = @($BatchSamples[$i..$last]) } -Depth 4 -Compress
            for ($attempt = 1; $attempt -le 3; $attempt++) {
                # Pin cleartext localhost to loopback, not a DNS or hosts-file result.
                if ($local) { $target.Host = if ($attempt -eq 2) { '::1' } else { '127.0.0.1' } }
                $content = [Net.Http.StringContent]::new($body, [Text.Encoding]::UTF8, 'application/json')
                $status = 0
                try {
                    $response = $client.PostAsync($target.Uri, $content).GetAwaiter().GetResult()
                    $status = [int]$response.StatusCode
                    $response.Dispose()
                } catch { $status = 0 } finally { $content.Dispose() }
                if ($status -ge 200 -and $status -lt 300) { break }
                if ($attempt -eq 3 -or ($status -notin 0, 408, 429 -and $status -lt 500)) {
                    if ($status) { throw "Upload failed (HTTP $status). State unchanged." }
                    throw 'Could not reach dashboard. State unchanged.'
                }
                Start-Sleep -Seconds $attempt
            }
        }
    } finally { $client.Dispose() }
}

if (-not ($Preview -or $Json)) {
    $statePath = Join-Path $PSScriptRoot 'state.json'
    try {
        $config = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'config.json')))
    } catch { throw 'Missing or invalid config.json. Run the installer first.' }
    $endpoint = Get-UploadEndpoint $config
}
if (-not $ProjectsDir) {
    $claude = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }
    $ProjectsDir = Join-Path $claude 'projects'
}

$culture = [Globalization.CultureInfo]::InvariantCulture
$now = [datetime]::UtcNow
$start = $now.AddDays(-$Days)
$end = $now.AddMinutes(10)
$fields = @{
    inputTokens = 'input_tokens'
    outputTokens = 'output_tokens'
    cacheReadTokens = 'cache_read_input_tokens'
    cacheWriteTokens = 'cache_creation_input_tokens'
}
$jsonOptions = @{}
if ((Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')) { $jsonOptions.DateKind = 'String' }
$previous = Read-PreviousFiles
$nextFiles = @{}
$samples = @{}
$sha = [Security.Cryptography.SHA256]::Create()
try {
    if (Test-Path -LiteralPath $ProjectsDir -PathType Container) { Read-Projects $ProjectsDir }
} finally { $sha.Dispose() }

$sorted = @($samples.Values | Sort-Object sampleKey)
if ($Preview -or $Json) {
    ConvertTo-Json -InputObject $sorted -Depth 4 -Compress:$Json
    return
}
if ($sorted.Count) {
    Send-Samples $sorted
    # Publish only after every batch succeeds. A failed retry is safe to replay.
    $state = ConvertTo-Json -InputObject @{ days = $Days; files = $nextFiles } -Depth 4 -Compress
    $tempPath = Join-Path $PSScriptRoot ([IO.Path]::GetRandomFileName())
    try {
        [IO.File]::WriteAllText($tempPath, $state)
        Move-Item -LiteralPath $tempPath -Destination $statePath -Force
    } finally { [IO.File]::Delete($tempPath) }
}
Write-Output "Uploaded $($sorted.Count) samples."
