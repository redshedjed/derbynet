// The script run on each Pi for a reading, and the reading of its output.
// It only looks; it changes nothing, and doesn't need sudo.

import type { Snapshot, Unit } from '../shared/types.ts';

export const PROBE = String.raw`
export PATH="$PATH:/usr/local/bin:/usr/sbin:/sbin" LC_ALL=C
kv() { printf '%s=%s\n' "$1" "$(printf '%s' "$2" | tr -d '\000' | tr '\n' ' ')" ; }
echo probe=1
kv hostname "$(hostname)"
kv model "$(cat /proc/device-tree/model 2>/dev/null | tr -d '\000')"
kv serial "$(cat /proc/device-tree/serial-number 2>/dev/null | tr -d '\000')"
kv os "$(. /etc/os-release 2>/dev/null ; echo "$PRETTY_NAME")"
kv uptime "$(cut -d. -f1 /proc/uptime)"
kv temp "$(vcgencmd measure_temp 2>/dev/null | sed -n 's/^temp=\([0-9.]*\).*/\1/p')"
kv tempmilli "$(cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null)"
kv throttled "$(vcgencmd get_throttled 2>/dev/null | sed -n 's/^throttled=//p')"
kv cpu "$(awk '/^cpu / {t = 0 ; for (i = 2 ; i <= 9 ; i++) t += $i ; print t, $5 + $6}' /proc/stat)"
kv load "$(cut -d' ' -f1 /proc/loadavg)"
kv cores "$(nproc)"
kv memtotal "$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)"
kv memavail "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)"
kv disk "$(df -P / | awk 'NR==2 {sub("%","",$5) ; print $5}')"
kv diskkb "$(df -P / | awk 'NR==2 {print $3, $4}')"
ip -o -4 addr show 2>/dev/null | awk '{split($4,a,"/") ; print "ip=" $2 " " a[1]}'
W=$(ls -d /sys/class/net/wlan* /sys/class/net/wlp* 2>/dev/null | head -n 1)
if [ -n "$W" ] ; then
    LINK=$(iw dev "$(basename "$W")" link 2>/dev/null)
    kv ssid "$(printf '%s\n' "$LINK" | sed -n 's/^[[:space:]]*SSID: //p')"
    kv dbm "$(printf '%s\n' "$LINK" | sed -n 's/^[[:space:]]*signal: \(-*[0-9]*\).*/\1/p')"
fi
INC=/var/www/html/derbynet/inc
kv version "$(cat $INC/generated-commit-hash.inc 2>/dev/null)"
kv revision "$(cat $INC/generated-version.inc 2>/dev/null)"
PI=$(command -v derbynet-pi)
if [ -n "$PI" ] ; then
    echo installed=1
    if grep -q 'status --json' "$PI" ; then
        echo "json=$(derbynet-pi status --json | tr -d '\n')"
    else
        # An older version: its roles, and whether their services are running
        CONF=/boot/firmware/derbynet.conf ; [ -f "$CONF" ] || CONF=/boot/derbynet.conf
        ROLES=$(sed -n -e 's/\r$//' -e 's/^ROLES=//p' "$CONF" 2>/dev/null | tail -n 1 | tr -d "\"'" | tr ',A-Z' ' a-z')
        kv roles "$ROLES"
        unit() { echo "unit=$1 $2 $(systemctl is-active "$2" 2>/dev/null)" ; }
        for r in $ROLES ; do
            case $r in
                server) unit $r nginx ; unit $r derbynet-export.timer ;;
                standby) unit $r nginx ; unit $r derbynet-sync.timer ;;
                timer) unit $r derbynet-timer.service ;;
                video) unit $r nginx ; unit $r derbynet-go2rtc.service ;;
            esac
        done
    fi
fi
echo end=1
`;

const num = (s: string | undefined): number | null => {
  if (s === undefined || s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const str = (v: unknown): string => typeof v === 'string' ? v : '';

export function parseProbe(text: string, at: number): Snapshot {
  const v: Record<string, string> = {};
  const ips: [string, string][] = [];
  const units: Unit[] = [];
  for (const line of text.split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq), value = line.slice(eq + 1).trim();
    if (key === 'ip') {
      const [dev = '', addr = ''] = value.split(' ');
      ips.push([dev, addr]);
    } else if (key === 'unit') {
      const [role = '', unit = '', state = 'unknown'] = value.split(' ');
      units.push({ role, unit, state, restarts: 0 });
    } else {
      v[key] = value;
    }
  }
  // Cut short (the Pi went down part-way), or a greeting instead of our output
  if (!v.probe || !v.end) throw new Error('The Pi sent an incomplete reading');

  let derbynet: Snapshot['derbynet'] = null;
  let roles = (v.roles ?? '').split(/\s+/).filter(Boolean);
  if (v.json !== undefined) {
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(v.json);
    } catch {
      throw new Error('The Pi sent a DerbyNet status that could not be read');
    }
    roles = str(j.roles).split(/\s+/).filter(Boolean);
    for (const u of Array.isArray(j.units) ? j.units : []) {
      units.push({ role: str(u.role), unit: str(u.unit), state: str(u.state), restarts: Number(u.restarts) || 0 });
    }
    derbynet = {
      now: Number(j.now) || 0,
      unknownRoles: str(j.unknownRoles), conflict: str(j.conflict),
      appliedRoles: str(j.appliedRoles), pinnedServer: str(j.pinnedServer),
      syncPasswordSet: j.syncPasswordSet === true, desktop: j.desktop === true,
      kioskRunning: j.kioskRunning === true,
      usingServers: typeof j.usingServers === 'string' ? j.usingServers : null,
      dataAsOf: typeof j.dataAsOf === 'number' ? j.dataAsOf : null,
      syncedFrom: str(j.syncedFrom), syncFailed: j.syncFailed === true,
      defaultPasswords: typeof j.defaultPasswords === 'string' ? j.defaultPasswords : null,
      videoError: str(j.videoError), serialPorts: str(j.serialPorts),
    };
  }
  const [cpuTotal = 0, cpuIdle = 0] = (v.cpu ?? '').split(' ').map(x => Number(x) || 0);
  const [diskUsedKb = 0, diskFreeKb = 0] = (v.diskkb ?? '').split(' ').map(x => Number(x) || 0);
  const milli = num(v.tempmilli);
  const throttled = v.throttled ? Number.parseInt(v.throttled, 16) : NaN;
  return {
    at,
    hostname: v.hostname ?? '', model: v.model ?? '', serial: v.serial ?? '', os: v.os ?? '',
    uptimeSec: num(v.uptime) ?? 0,
    tempC: num(v.temp) ?? (milli === null ? null : milli / 1000),
    throttled: Number.isNaN(throttled) ? null : throttled,
    cpuTotal, cpuIdle, diskUsedKb, diskFreeKb,
    load1: num(v.load) ?? 0, cores: num(v.cores) ?? 1,
    memTotalKb: num(v.memtotal) ?? 0, memAvailableKb: num(v.memavail) ?? 0,
    diskUsedPct: num(v.disk),
    lan: ips.filter(([d]) => /^(eth|en)/.test(d)).map(([, a]) => a),
    wifi: ips.filter(([d]) => /^wl/.test(d)).map(([, a]) => a),
    wifiSsid: v.ssid ?? '', wifiDbm: num(v.dbm),
    installed: v.installed === '1',
    version: v.version ?? '', revision: v.revision ?? '',
    roles, units, derbynet,
  };
}
