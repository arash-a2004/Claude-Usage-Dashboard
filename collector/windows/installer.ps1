# Invoked by the install.cmd header in a fresh Windows PowerShell 5.1 process.
$ErrorActionPreference = 'Stop'
$bundle = [IO.File]::ReadAllText($env:CLAUDE_USAGE_INSTALLER, [Text.Encoding]::UTF8)
$marker = [regex]::Match($bundle, '(?m)^#\x20COLLECTOR_PAYLOAD\r?\n')
if (-not $marker.Success) { throw 'Missing collector payload. Download the installer again.' }
$payload = $bundle.Substring($marker.Index + $marker.Length)
if ([string]::IsNullOrWhiteSpace($payload)) { throw 'Empty collector payload.' }

# Import the same URL/token checks that every scheduled upload uses, without syncing.
$collector = [scriptblock]::Create($payload)
. $collector
$url = $env:CLAUDE_USAGE_URL
$token = $env:CLAUDE_USAGE_TOKEN
if ([string]::IsNullOrWhiteSpace($url)) { $url = Read-Host 'Dashboard URL' }
if ([string]::IsNullOrWhiteSpace($token)) {
    $secret = Read-Host 'Personal install token' -AsSecureString
    try { $token = [pscredential]::new('collector', $secret).GetNetworkCredential().Password }
    finally { $secret.Dispose() }
}
$config = @{ url = $url.TrimEnd('/'); token = $token }
$null = Get-UploadEndpoint $config

# Protect the directory before creating any files. Recreate old files so they cannot
# retain explicit grants from a previous installation or point to another location.
$directory = Join-Path $env:LOCALAPPDATA 'ClaudeUsageDashboard'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$folder = [IO.Directory]::CreateDirectory($directory)
if ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Install folder cannot be a link.' }
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
    $identity.User, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow'
))
Set-Acl -LiteralPath $directory -AclObject $acl

$scriptPath = Join-Path $directory 'collector.ps1'
$configPath = Join-Path $directory 'config.json'
# Another member's or server's successful sync must not suppress this first upload.
[IO.File]::Delete((Join-Path $directory 'state.json'))
[IO.File]::Delete($scriptPath)
[IO.File]::Delete($configPath)
[IO.File]::WriteAllText($scriptPath, $payload, [Text.UTF8Encoding]::new($true))
[IO.File]::WriteAllText($configPath, (ConvertTo-Json -InputObject $config -Compress))

# Run only as this logged-in user. Neither the token nor the URL enters task arguments.
$action = New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') `
    -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}"' -f $scriptPath)
$principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
$logon = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
$timer = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 30)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$null = Register-ScheduledTask -TaskName 'ClaudeUsageDashboard' -Action $action -Trigger @($logon, $timer) `
    -Settings $settings -Principal $principal -Force
Write-Output "Installed $scriptPath. First sync in one minute, then every 30 minutes and at logon."
