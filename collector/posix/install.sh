#!/usr/bin/env bash
# Bash 3.2+. The built installer must be saved to a file before it is run.
set +x
set -eo pipefail
umask 077

fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }
usage() {
    printf '%s\n' \
        'bash install.sh [--url URL] [--token TOKEN] [--no-schedule]' \
        'bash install.sh --run [--full] [--projects-dir DIR] [--days N] [--preview | --json]' \
        'bash install.sh --status | --uninstall' \
        'Configuration defaults to CLAUDE_USAGE_URL and CLAUDE_USAGE_TOKEN.'
}

url=${CLAUDE_USAGE_URL:-}
token=${CLAUDE_USAGE_TOKEN:-}
unset CLAUDE_USAGE_URL CLAUDE_USAGE_TOKEN
action=install
schedule=yes
run_args=()
while (( $# )); do
    case "$1" in
        --url|--token)
            (( $# >= 2 )) || fail "$1 needs a value."
            if [[ $1 == --url ]]; then url=$2; else token=$2; fi
            shift ;;
        --uninstall|--status|--run)
            [[ $action == install ]] || fail 'Choose only one action.'
            action=${1#--} ;;
        --no-schedule) schedule=no ;;
        --projects-dir|--days)
            (( $# >= 2 )) || fail "$1 needs a value."
            run_args+=("$1" "$2")
            shift ;;
        --full|--preview|--json) run_args+=("$1") ;;
        --help|-h) usage; exit 0 ;;
        *) usage >&2; fail 'Unknown option.' ;;
    esac
    shift
done
[[ $action == run || ${#run_args[@]} == 0 ]] || fail 'Collector options require --run.'
[[ $HOME == /* && $HOME != / ]] || fail 'Set HOME to your home directory.'
platform=$(uname -s)
case "$platform" in
    Darwin) app="$HOME/Library/Application Support/ClaudeUsageDashboard" ;;
    Linux) app="$HOME/.local/share/claude-usage-dashboard" ;;
    *) fail 'Only macOS and Linux are supported.' ;;
esac
[[ ! -L $app ]] || fail 'Refusing a symlinked installation directory.'
collector="$app/collector.py"
label=com.claude-usage-dashboard.collector
plist="$HOME/Library/LaunchAgents/$label.plist"
units="$HOME/.config/systemd/user"
unit=claude-usage-dashboard
scheduler=none
if [[ -f $app/schedule ]]; then read -r scheduler < "$app/schedule"; fi

# Preserve unrelated jobs, including when replacing an earlier installation.
update_cron() {
    local mode=$1 jobs errors
    jobs=$(mktemp "$app/crontab.XXXXXX")
    errors=$(mktemp "$app/cron-error.XXXXXX")
    if ! LC_ALL=C crontab -l > "$jobs" 2> "$errors"; then
        if ! grep -qi 'no crontab for' "$errors"; then
            rm -f "$jobs" "$errors"
            fail 'Could not read the user crontab; it was not modified.'
        fi
    fi
    {
        sed '/# claude-usage-dashboard-collector$/d' "$jobs"
        if [[ $mode == install ]]; then
            "$python" -I -c 'import shlex, sys
cmd = " ".join(map(shlex.quote, sys.argv[1:])).replace("%", "\\%")
print("*/30 * * * * " + cmd + " # claude-usage-dashboard-collector")' "$python" -I "$collector"
        fi
    } | crontab -
    rm -f "$jobs" "$errors"
}

remove_schedule() {
    case "$scheduler" in
        launchd)
            launchctl bootout "gui/$UID/$label" 2>/dev/null || true
            rm -f "$plist" ;;
        systemd)
            systemctl --user disable --now "$unit.timer"
            rm -f "$units/$unit.service" "$units/$unit.timer"
            systemctl --user daemon-reload ;;
        cron) update_cron remove ;;
    esac
    rm -f "$app/schedule"
}

case "$action" in
    status)
        if [[ -f $collector && -f $app/config.json ]]; then
            printf 'Installed: %s\nSchedule: %s\n' "$app" "$scheduler"
        else
            printf 'Not installed.\n'
        fi
        exit 0 ;;
    uninstall)
        remove_schedule
        rm -f "$collector" "$app/config.json" "$app/state.json"
        rmdir "$app" 2>/dev/null || true
        printf 'Claude Usage Dashboard collector uninstalled.\n'
        exit 0 ;;
esac

python=$(type -P python3) || fail 'Install Python 3.6 or newer first.'
"$python" -I -c 'import sys; sys.exit(sys.version_info < (3, 6))' || fail 'Python 3.6 or newer is required.'
if [[ $action == run ]]; then
    [[ -f $collector ]] || fail 'Install the collector first.'
    exec "$python" -I "$collector" "${run_args[@]}"
fi

[[ -f $0 && -n ${BASH_SOURCE[0]} ]] || fail 'Save the built installer and run bash install.sh.'
if [[ -t 0 ]]; then
    if [[ -z $url ]]; then read -r -p 'Dashboard URL: ' url; fi
    if [[ -z $token ]]; then read -rs -p 'Install token: ' token; printf '\n'; fi
fi
[[ -n $url && -n $token ]] || fail 'Set CLAUDE_USAGE_URL and CLAUDE_USAGE_TOKEN or supply --url and --token.'
mkdir -p "$app"
[[ -O $app ]] || fail 'Installation directory must be owned by the current user.'
chmod 700 "$app"
payload=$(mktemp "$app/collector.XXXXXX")
trap 'rm -f "$payload"' EXIT
sed '1,/^# COLLECTOR_PAYLOAD$/d' < "$0" > "$payload"
[[ -s $payload ]] || fail 'Missing payload. Download the built installer, not the template.'
CLAUDE_USAGE_URL="$url" CLAUDE_USAGE_TOKEN="$token" "$python" -I "$payload" --configure
unset url token
mv -f "$payload" "$collector"
trap - EXIT
printf 'Installed: %s\n' "$app"
if [[ $schedule == no ]]; then exit 0; fi

remove_schedule
if [[ $platform == Darwin ]]; then
    mkdir -p "${plist%/*}"
    "$python" -I - "$plist" "$label" "$python" "$collector" <<'PY'
import os, plistlib, sys
path, label, python, collector = sys.argv[1:]
job = {'Label': label, 'ProgramArguments': [python, '-I', collector],
       'RunAtLoad': True, 'StartInterval': 1800}
if os.environ.get('CLAUDE_CONFIG_DIR'):
    job['EnvironmentVariables'] = {'CLAUDE_CONFIG_DIR': os.path.abspath(os.environ['CLAUDE_CONFIG_DIR'])}
with open(path, 'wb') as handle:
    plistlib.dump(job, handle)
PY
    printf 'launchd\n' > "$app/schedule"
    launchctl bootstrap "gui/$UID" "$plist"
elif command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
    mkdir -p "$units"
    # Use systemd's home specifier so spaces in the home directory stay literal.
    printf '%s\n' '[Unit]' 'Description=Sync Claude usage metadata' \
        '[Service]' 'Type=oneshot' \
        'ExecStart=/usr/bin/env python3 -I "%h/.local/share/claude-usage-dashboard/collector.py"' \
        > "$units/$unit.service"
    printf '%s\n' '[Unit]' 'Description=Sync Claude usage every 30 minutes' \
        '[Timer]' 'OnActiveSec=1s' 'OnUnitActiveSec=30min' \
        '[Install]' 'WantedBy=timers.target' > "$units/$unit.timer"
    printf 'systemd\n' > "$app/schedule"
    systemctl --user daemon-reload
    systemctl --user enable --now "$unit.timer"
elif command -v crontab >/dev/null; then
    update_cron install
    printf 'cron\n' > "$app/schedule"
else
    fail 'No systemd user manager or crontab. Run bash install.sh --run manually.'
fi
printf 'Scheduled sync every 30 minutes.\n'
exit
# COLLECTOR_PAYLOAD
