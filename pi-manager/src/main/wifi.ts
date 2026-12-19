// Joining a Wi-Fi network.  The Pi does it by itself, since the connection to
// it may well go while it does, and goes back to the network it was on if it
// can't join.  Needs NetworkManager, so Raspberry Pi OS 12 or later.

import { createHash } from 'node:crypto';
import type { Wifi } from '../shared/types.ts';
import { quote } from './commands.ts';

/** Longer than JOIN can take, including going back. */
export const JOIN_MS = 170_000;

// GLib's key files: a backslash escapes, and spaces at the start would be dropped
const escaped = (s: string) => s.replaceAll('\\', '\\\\').replaceAll(' ', '\\s');

export function checkWifi({ ssid, password, country }: Wifi): void {
  const bytes = Buffer.byteLength(ssid);
  if (bytes < 1 || bytes > 32 || /[\x00-\x1f\x7f]/.test(ssid)) throw new Error('A network name has 1 to 32 characters.');
  if (password !== '' && !/^([\x20-\x7e]{8,63}|[0-9A-Fa-f]{64})$/.test(password)) {
    throw new Error('A Wi-Fi password has 8 to 63 letters, digits and symbols. Leave it blank if the network has none.');
  }
  if (!/^[A-Z]{2}$/.test(country)) throw new Error('Enter the country as two letters, such as US.');
}

/** Always the same for a network, so joining it again replaces what was saved before. */
export function profileIds(ssid: string): { uuid: string; file: string } {
  const h = createHash('sha256').update('pi-manager ' + ssid).digest('hex');
  return {
    uuid: [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16), 'a' + h.slice(17, 20), h.slice(20, 32)].join('-'),
    file: '/etc/NetworkManager/system-connections/pi-manager-' + h.slice(0, 12) + '.nmconnection',
  };
}

/** NetworkManager's file for the network. The name is given as bytes, which need no escaping. */
export function profile(wifi: Wifi): string {
  return [
    '[connection]', 'id=' + escaped(wifi.ssid), 'uuid=' + profileIds(wifi.ssid).uuid, 'type=wifi',
    'autoconnect-priority=10',   // ahead of the networks it knew before
    '[wifi]', 'mode=infrastructure', 'ssid=' + [...Buffer.from(wifi.ssid)].map(b => b + ';').join(''),
    ...(wifi.hidden ? ['hidden=true'] : []),
    ...(wifi.password ? ['[wifi-security]', 'key-mgmt=wpa-psk', 'psk=' + escaped(wifi.password)] : []),
    '[ipv4]', 'method=auto', 'may-fail=false', '[ipv6]', 'method=auto', '',
  ].join('\n');
}

const DIR = '/run/pi-manager-wifi';

const JOIN = `
export LC_ALL=C
umask 077
cd ${DIR} || exit 1
up() { nmcli --wait 30 connection up uuid "$1" ifname "$DEV" 2>&1 ; }
finish() { rm -f new old ; echo "$1" > result.new ; mv result.new result ; exit ; }

HAD=$(nmcli -g GENERAL.CON-UUID device show "$DEV" | head -n 1)
[ "$HAD" = "--" ] && HAD=""
RADIO=$(nmcli radio wifi)
# The radio stays off until a country is set
if command -v raspi-config >/dev/null && [ -z "$(raspi-config nonint get_wifi_country 2>/dev/null)" ] ; then
    raspi-config nonint do_wifi_country "$COUNTRY"
fi
command -v rfkill >/dev/null && rfkill unblock wifi
nmcli radio wifi on
for i in $(seq 15) ; do   # until it's neither unmanaged (10) nor unavailable (20)
    case "$(nmcli -g GENERAL.STATE device show "$DEV")" in 10*|20*|"") sleep 1 ;; *) break ;; esac
done

[ -f "$FILE" ] && cp -p "$FILE" old
cat new > "$FILE" && chmod 600 "$FILE"
nmcli connection load "$FILE"
for i in 1 2 ; do
    nmcli device wifi rescan ifname "$DEV"
    sleep 3
    if OUT=$(up "$ID") ; then
        finish "joined $(nmcli -g IP4.ADDRESS device show "$DEV" | head -n 1 | cut -d/ -f1)"
    fi
    case "$OUT" in *[Ss]ecrets*) break ;; esac
done

# Back to how it was
if [ -f old ] ; then cat old > "$FILE" ; nmcli connection load "$FILE"
else nmcli connection delete uuid "$ID" ; rm -f "$FILE" ; fi
if [ -n "$HAD" ] ; then
    up "$HAD" || { sleep 3 ; up "$HAD" ; }
elif [ "$RADIO" = disabled ] ; then
    nmcli radio wifi off
fi
finish "failed $(echo "$OUT" | tr '\\n' ' ')"
`;

/** Starts it, as root. It carries on after this ends, and leaves how it went for JOIN_RESULT. */
export function startJoin(wifi: Wifi): string {
  checkWifi(wifi);
  const { uuid, file } = profileIds(wifi.ssid);
  return `
if ! command -v nmcli >/dev/null || ! systemctl is-active --quiet NetworkManager ; then
    echo "This needs NetworkManager, which comes with Raspberry Pi OS 12 (Bookworm) or later." ; exit 1
fi
DEV=$(nmcli -t -f DEVICE,TYPE device | sed -n 's/:wifi$//p' | head -n 1)
[ -n "$DEV" ] || { echo "It has no Wi-Fi." ; exit 1 ; }
rm -rf ${DIR} && mkdir -m 700 ${DIR} || exit 1
# With printf, which is part of the shell, so the password is never in a list of processes
(umask 077 ; printf '%s' ${quote(profile(wifi))} > ${DIR}/new ; printf '%s' ${quote(JOIN)} > ${DIR}/join)
DEV="$DEV" ID=${uuid} FILE=${file} COUNTRY=${wifi.country} setsid nohup bash ${DIR}/join >/dev/null 2>&1 </dev/null &
`;
}

/** Prints nothing until it's over. */
export const JOIN_RESULT = `[ ! -f ${DIR}/result ] || cat ${DIR}/result`;

/** null: it isn't over. */
export function readResult(output: string, ssid: string): null | { ok: boolean; text: string } {
  const m = /^(joined|failed) ?(.*)$/m.exec(output);
  if (!m) return null;
  if (m[1] === 'joined') return { ok: true, text: 'joined ' + ssid + (m[2] ? ', at ' + m[2] : '') + '.' };
  const why = m[2]!;
  return { ok: false, text: 'couldn\'t join ' + ssid + ': ' + (
    /secrets/i.test(why) ? 'the password was refused.'
      : /could not be found|no network with ssid/i.test(why) ? 'it can\'t find that network. Check the name, and that it\'s in range.'
        : /ip configuration/i.test(why) ? 'the network didn\'t give it an address.'
          : why.replace(/^Error: /, '').trim() || 'no reason given.') };
}
