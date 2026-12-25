import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'collector-dist');
const source = name => readFileSync(resolve(root, 'collector', name), 'utf8').replaceAll('\r\n', '\n').trimEnd();
const header = String.raw`@echo off
setlocal DisableDelayedExpansion
set "CLAUDE_USAGE_INSTALLER=%~f0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "$ErrorActionPreference='Stop'; $text=[IO.File]::ReadAllText($env:CLAUDE_USAGE_INSTALLER); $part=[regex]::Match($text,'(?ms)^:POWERSHELL_INSTALLER\r?\n(.*?)^# COLLECTOR_PAYLOAD\r?\n'); if (!$part.Success) { throw 'Incomplete installer' }; & ([scriptblock]::Create($part.Groups[1].Value))"
exit /b %errorlevel%
:POWERSHELL_INSTALLER`;
const cmd = [header, source('windows/installer.ps1'), '# COLLECTOR_PAYLOAD', source('windows/collector.ps1'), ''].join('\n');
const template = source('posix/install.sh');
if (!template.endsWith('\n# COLLECTOR_PAYLOAD')) throw new Error('Missing shell payload marker.');
mkdirSync(dist, { recursive: true });
writeFileSync(resolve(dist, 'install.cmd'), cmd.replaceAll('\n', '\r\n'));
writeFileSync(resolve(dist, 'install.sh'), `${template}\n${source('posix/collector.py')}\n`, { mode: 0o755 });
