#!/usr/bin/env python3
"""Read Claude Code usage metadata; preview locally or sync to the dashboard."""

import argparse
import datetime as dt
import hashlib
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
from urllib.parse import urlsplit


HERE = Path(__file__).resolve().parent
CONFIG = HERE / 'config.json'
STATE = HERE / 'state.json'
BATCH_SIZE = 500
COUNTS = {
    'inputTokens': 'input_tokens',
    'outputTokens': 'output_tokens',
    'cacheReadTokens': 'cache_read_input_tokens',
    'cacheWriteTokens': 'cache_creation_input_tokens',
}
LAN = tuple(ipaddress.ip_network(net) for net in (
    '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '::1/128', 'fc00::/7',
))


class CollectorError(Exception):
    """An error safe to display without printing config or transcript contents."""


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def timestamp(value):
    # Python 3.6 doesn't have datetime.fromisoformat or support ':' in %z.
    match = re.fullmatch(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)', value)
    if not match:
        raise ValueError('Invalid timestamp')
    base, fraction, zone = match.groups()
    zone = '+0000' if zone == 'Z' else zone.replace(':', '')
    micros = (fraction or '')[:6].ljust(6, '0')
    return dt.datetime.strptime(base + '.' + micros + zone, '%Y-%m-%dT%H:%M:%S.%f%z').astimezone(dt.timezone.utc)


def parse_sample(row, fallback_session, start, end):
    if not isinstance(row, dict) or row.get('type') != 'assistant':
        return None
    message = row.get('message')
    if not isinstance(message, dict) or not isinstance(message.get('usage'), dict):
        return None
    message_id = message.get('id')
    if not isinstance(message_id, str) or not message_id.strip():
        return None
    model = message.get('model')
    if model is None or model == '':
        model = 'unknown'
    if not isinstance(model, str) or not re.fullmatch(r'[ -~]{1,100}', model):
        return None
    model = model.strip() or 'unknown'
    if model == '<synthetic>' or not isinstance(row.get('timestamp'), str):
        return None
    when = timestamp(row['timestamp'])
    if not start <= when <= end:
        return None
    session = row.get('sessionId')
    if session is not None and not isinstance(session, str):
        return None
    counts = {key: message['usage'].get(field, 0) for key, field in COUNTS.items()}
    if any(type(value) is not int or not 0 <= value <= 2**53 - 1 for value in counts.values()):
        return None
    return {
        'sampleKey': digest(message_id),
        'occurredAt': when.isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
        'model': model,
        'sessionKey': digest(session if session and session.strip() else fallback_session),
        **counts,
    }


def read_transcript(path, start, end, samples):
    with path.open('rb') as transcript:
        for line in transcript:
            try:
                sample = parse_sample(json.loads(line.decode('utf-8')), path.stem, start, end)
            except (ValueError, OverflowError, RecursionError):
                continue
            if sample is None:
                continue
            current = samples.get(sample['sampleKey'])
            if current is None:
                samples[sample['sampleKey']] = sample
                continue
            current['occurredAt'] = min(current['occurredAt'], sample['occurredAt'])
            for field in COUNTS:
                current[field] = max(current[field], sample[field])
            if current['model'] == 'unknown':
                current['model'] = sample['model']


def scan(projects, days, previous):
    now = dt.datetime.now(dt.timezone.utc)
    start, end = now - dt.timedelta(days=days), now + dt.timedelta(minutes=10)
    files, samples = {}, {}
    for root, dirs, names in os.walk(str(projects)):
        dirs.sort()
        for name in sorted(names):
            if not name.endswith('.jsonl'):
                continue
            path = Path(root) / name
            try:
                info = path.lstat()
                if not stat.S_ISREG(info.st_mode):
                    continue
                # Record the pre-read fingerprint so concurrent appends get reread.
                key = hashlib.sha256(os.fsencode(path.absolute())).hexdigest()
                fingerprint = {'size': info.st_size, 'mtime': info.st_mtime_ns}
                if previous.get(key) != fingerprint:
                    read_transcript(path, start, end, samples)
                files[key] = fingerprint
            except FileNotFoundError:
                # A transcript may disappear during a scan; don't cache it.
                continue
    return [samples[key] for key in sorted(samples)], files


def save_json(path, data):
    # Create with mode 0600, then publish atomically, even on re-install.
    with tempfile.NamedTemporaryFile('w', dir=str(path.parent), delete=False) as temp:
        try:
            json.dump(data, temp, separators=(',', ':'))
            temp.close()
            os.replace(temp.name, str(path))
        finally:
            if os.path.exists(temp.name):
                os.unlink(temp.name)


def previous_files(days):
    try:
        state = json.loads(STATE.read_text(encoding='utf-8'))
        if not isinstance(state, dict) or state.get('days') != days:
            return {}
        files = state.get('files')
        if not isinstance(files, dict):
            return {}
        for key, entry in files.items():
            if not (re.fullmatch('[0-9a-f]{64}', key) and isinstance(entry, dict)
                    and type(entry.get('size')) is int and entry['size'] >= 0
                    and type(entry.get('mtime')) is int):
                return {}
        return files
    except (OSError, ValueError, RecursionError):
        return {}


def validate(config):
    if not isinstance(config, dict):
        raise CollectorError('Invalid config.json.')
    url, token = config.get('url'), config.get('token')
    if not isinstance(token, str) or not re.fullmatch(r'[!-~]+', token):
        raise CollectorError('Missing or invalid install token.')
    if not isinstance(url, str) or not re.fullmatch(r'[!-~]+', url) or any(c in url for c in '\\?#'):
        raise CollectorError('Invalid dashboard URL.')
    target = urlsplit(url)
    if (target.scheme not in ('http', 'https') or not target.hostname or target.port == 0
            or target.username is not None or '%' in target.netloc):
        raise CollectorError('Expected a dashboard HTTP(S) URL without credentials.')
    if target.scheme == 'http' and target.hostname != 'localhost':
        try:
            address = ipaddress.ip_address(target.hostname)
        except ValueError:
            address = None
        if address is None or not any(address in net for net in LAN):
            raise CollectorError('HTTP requires localhost or a numeric LAN/loopback address. Otherwise use HTTPS.')
    return target, token


def connect(target):
    # http.client uses neither proxy environment variables nor automatic redirects.
    # Explicit defaults also prevent older http.client versions from splitting
    # the trailing component of an IPv6 literal off as a port.
    if target.scheme == 'https':
        return http.client.HTTPSConnection(target.hostname, target.port or 443, timeout=30)
    port = target.port or 80
    if target.hostname != 'localhost':
        return http.client.HTTPConnection(str(ipaddress.ip_address(target.hostname)), port, timeout=30)
    # Never rely on DNS or hosts-file entries for the localhost exception.
    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=30)
    try:
        connection.connect()
        return connection
    except OSError:
        return http.client.HTTPConnection('::1', port, timeout=30)


def upload(target, token, samples):
    path = target.path.rstrip('/') + '/api/ingest/samples'
    headers = {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', 'Host': target.netloc}
    for offset in range(0, len(samples), BATCH_SIZE):
        batch = samples[offset:offset + BATCH_SIZE]
        connection = connect(target)
        try:
            connection.request('POST', path, json.dumps({'samples': batch}).encode('utf-8'), headers)
            response = connection.getresponse()
            if not 200 <= response.status < 300:
                raise CollectorError('Upload failed (HTTP {}). State unchanged.'.format(response.status))
        finally:
            connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview', action='store_true', help='scan without uploading or changing state')
    parser.add_argument('--json', action='store_true', help='preview as a JSON array')
    parser.add_argument('--projects-dir', type=Path, help='override the Claude projects directory')
    parser.add_argument('--days', type=int, default=7, help='lookback window in days (default: 7)')
    parser.add_argument('--full', action='store_true', help='rescan even unchanged transcripts within the window')
    parser.add_argument('--configure', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.configure:
        config = {'url': os.environ.get('CLAUDE_USAGE_URL', '').rstrip('/'),
                  'token': os.environ.get('CLAUDE_USAGE_TOKEN')}
        validate(config)
        # Don't carry over a previous member's successful sync after reconfiguration.
        if STATE.exists():
            STATE.unlink()
        save_json(CONFIG, config)
        return
    if not 1 <= args.days < dt.datetime.now(dt.timezone.utc).toordinal():
        parser.error('--days must be a positive number of days within the date range')
    preview = args.preview or args.json
    if not preview:
        if not CONFIG.is_file():
            raise CollectorError('Missing config.json. Run the installer first.')
        target, token = validate(json.loads(CONFIG.read_text(encoding='utf-8')))
    claude = Path(os.environ.get('CLAUDE_CONFIG_DIR') or Path.home() / '.claude')
    projects = (args.projects_dir or claude / 'projects').expanduser()
    previous = {} if preview or args.full else previous_files(args.days)
    samples, files = scan(projects, args.days, previous)
    if args.json:
        print(json.dumps(samples))
    elif preview:
        print(json.dumps(samples, indent=2))
    else:
        if samples:
            upload(target, token, samples)
            # All batches must succeed. Retrying earlier batches is idempotent.
            save_json(STATE, {'days': args.days, 'files': files})
        print('Uploaded {} samples.'.format(len(samples)))


if __name__ == '__main__':
    try:
        main()
    except CollectorError as error:
        sys.exit(str(error))
    except (OSError, ValueError, RecursionError, http.client.HTTPException) as error:
        sys.exit('Collector failed ({}). Check config, file access and network.'.format(type(error).__name__))
