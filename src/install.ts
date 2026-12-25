import { isIP } from 'node:net';

/** Validate once at startup, before generating a command containing an install token. */
export function installationOrigin(value: string): string {
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('PUBLIC_URL must be a server origin without credentials, path, query or fragment.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const local = host === 'localhost' || host === '::1' ||
    (isIP(host) === 4 && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) ||
    (isIP(host) === 6 && /^f[cd]/.test(host));
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local)) || !/^[a-z0-9.:[\]-]+$/i.test(url.host)) {
    throw new Error('PUBLIC_URL requires HTTPS except on localhost or a private IP address.');
  }
  return url.origin;
}

export function installCommands(serverUrl: string, token: string): { windows: string; unix: string } {
  const base = installationOrigin(serverUrl);
  if (!/^[\w-]+$/.test(token)) throw new Error('Invalid token format.');
  return {
    windows: `& { $ErrorActionPreference='Stop'; $f=Join-Path $env:TEMP (([guid]::NewGuid()).ToString()+'.cmd'); ` +
      `try { Invoke-WebRequest '${base}/download/install.cmd' -OutFile $f -UseBasicParsing -MaximumRedirection 0; ` +
      `$env:CLAUDE_USAGE_URL='${base}'; $env:CLAUDE_USAGE_TOKEN='${token}'; & $f } ` +
      `finally { Remove-Item Env:CLAUDE_USAGE_TOKEN,$f -ErrorAction SilentlyContinue } }`,
    unix: `(f=$(mktemp) || exit 1; trap 'rm -f "$f"' EXIT; [ "$(curl -fsS -w '%{http_code}' '${base}/download/install.sh' -o "$f")" = 200 ] && ` +
      `CLAUDE_USAGE_URL='${base}' CLAUDE_USAGE_TOKEN='${token}' bash "$f")`,
  };
}
