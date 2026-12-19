// The shell commands behind the controls.  Values from the window are checked
// here, since they end up in scripts that run as root.

import { ROLES } from '../shared/types.ts';

const quote = (s: string) => '\'' + s.replaceAll('\'', '\'\\\'\'') + '\'';

/**
 * Runs the script that follows on its input, as root.  The first line of input
 * is the password, kept out of the command line, where other users could see
 * it.  It's read here, rather than left to sudo, because a sudo that doesn't
 * ask for one would leave it to be run as the script's first command.
 */
export const AS_ROOT = 'bash -c ' + quote(`
IFS= read -r PW
if sudo -n true 2>/dev/null ; then exec sudo bash -s ; fi
{ printf "%s\\n" "$PW" ; exec cat ; } | sudo -S -p "" bash -s
`);

export const ROOT_MARK = '::root';

/** What to send to AS_ROOT. In a function, so nothing in it can read the rest of the script as its own input. */
export function rootInput(password: string, body: string): string {
  return password + '\nmain() {\necho ' + ROOT_MARK + '\n' + body + '\n}\nmain </dev/null 2>&1\n';
}

// After a moment, so this command can finish before the connection goes
const soon = (what: string) => `nohup sh -c 'sleep 1 ; systemctl ${what}' >/dev/null 2>&1 &`;
export const REBOOT = soon('reboot');
export const POWER_OFF = soon('poweroff');

export function checkRoles(roles: string[]): string[] {
  const known = ROLES.filter(r => roles.includes(r));
  if (known.length !== new Set(roles).size) throw new Error('Unknown role: ' + roles.join(' '));
  if (known.includes('server') && known.includes('standby')) throw new Error('A Pi can\'t be both the server and a standby.');
  return known;
}

/** It goes inside double quotes in derbynet.conf, which is read as a shell script. */
export const SYNC_PASSWORD = /^[A-Za-z0-9_.@%+=:,-]{4,64}$/;

const CONF = `
CONF=/boot/firmware/derbynet.conf
[ -f /boot/firmware/config.txt ] || CONF=/boot/derbynet.conf
[ -f "$CONF" ] || { echo "There is no $CONF: run DerbyNet's setup.sh on this Pi first." ; exit 1 ; }
put() {  # put NAME, with the value in VALUE
    awk -v name="$1" '
        function line() { print name "=\\"" ENVIRON["VALUE"] "\\"" ; done = 1 }
        { sub(/\\r$/, "") }
        index($0, name "=") == 1 { if (!done) line() ; next }
        { print }
        END { if (!done) line() }' "$CONF" > "$CONF.new" && mv -f "$CONF.new" "$CONF" && sync || exit 1
}
`;

export function setRoles(roles: string[], syncPassword: string): string {
  const list = checkRoles(roles).join(' ');
  if (syncPassword !== '' && !SYNC_PASSWORD.test(syncPassword)) {
    throw new Error('A sync password needs 4 to 64 letters, digits, or these: _ . @ % + = : , -');
  }
  return CONF + `VALUE=${quote(list)} put ROLES\n`
    + (syncPassword ? `VALUE=${quote(syncPassword)} put SYNC_PASSWORD\n` : '')
    + 'derbynet-pi apply';
}

export const ADD_TIMER_ROLE = CONF + `
ROLES=$(sed -n -e 's/\\r$//' -e 's/^ROLES="*\\([^"]*\\)"*$/\\1/p' "$CONF" | head -n 1)
case " $ROLES " in *" timer "*) ;; *) VALUE="$ROLES timer" put ROLES ;; esac
derbynet-pi apply`;

const UNIT = /^[A-Za-z0-9@_.-]+$/;

export function restartUnit(unit: string): string {
  if (!UNIT.test(unit)) throw new Error('Not a service: ' + unit);
  return `systemctl restart ${unit} && echo "Restarted ${unit}." && sleep 1 && systemctl --no-pager --lines=5 status ${unit}`;
}

export function unitLog(unit: string): string {
  if (!UNIT.test(unit)) throw new Error('Not a service: ' + unit);
  return `journalctl -u ${unit} -n 300 --no-pager -o short-iso`;
}

// kiosk.sh starts it again 3 seconds later
export const RESTART_BROWSER =
  'if pkill -f "[c]hromium.*--kiosk" ; then echo "Closed the browser; it starts again in a few seconds." ; else echo "The kiosk browser is not running." ; exit 1 ; fi';

export const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/;
export const READY_MARK = '::ready', VERSION_MARK = '::version ';

/**
 * Updates DerbyNet from GitHub, as the login's own user.  setup.sh calls sudo
 * many times over many minutes, so this needs a terminal (a pty): sudo
 * remembers the password for a terminal, and the loop keeps it remembered.
 * The password is sent once READY_MARK shows that echoing is off.
 */
export function update(branch: string): string {
  if (branch !== '' && !BRANCH.test(branch)) throw new Error('That isn\'t a branch name: ' + branch);
  return 'bash -c ' + quote(`
trap "" HUP
export GIT_TERMINAL_PROMPT=0
stty -echo
echo "${READY_MARK}"
IFS= read -r PW
if ! sudo -n true 2>/dev/null ; then
    printf "%s\\n" "$PW" | sudo -S -p "" -v || { echo "This login can't use sudo, or its password is wrong." ; exit 1 ; }
fi
unset PW
( while sleep 50 ; do sudo -n -v || exit ; done ) >/dev/null 2>&1 &
KEEP=$!
trap "kill $KEEP 2>/dev/null" EXIT
REPO=""
for d in "$HOME/derbynet" "$HOME"/*/ "$HOME"/*/*/ ; do
    [ -e "$d/.git" ] && [ -d "$d/website" ] && [ -d "$d/installer" ] && { REPO=$(cd "$d" && pwd) ; break ; }
done
[ -n "$REPO" ] || { echo "No DerbyNet source checkout in $HOME. Set this Pi up by hand first." ; exit 1 ; }
cd "$REPO" || exit 1
echo "Updating $REPO, now at $(git log -1 --format="%h %s")"
CHANGES=$(git status --porcelain --untracked-files=no)
[ -z "$CHANGES" ] || { echo "Files here have been changed by hand, so it was left alone:" ; echo "$CHANGES" ; exit 1 ; }
git fetch origin || { echo "Couldn't reach GitHub. Does this Pi have internet access?" ; exit 1 ; }
BRANCH=${quote(branch)}
if [ -n "$BRANCH" ] ; then git checkout "$BRANCH" || exit 1 ; fi
git merge --ff-only "@{upstream}" || { echo "Couldn't update branch $(git branch --show-current)." ; exit 1 ; }
echo "Now at $(git log -1 --format="%h %s")"
bash installer/rpi/setup.sh </dev/null || { echo "setup.sh failed." ; exit 1 ; }
echo "${VERSION_MARK}$(git rev-parse HEAD)"
`);
}

/** Terminal output as plain text: no colours, and progress bars as they ended up. */
export function plain(text: string): string {
  return text
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>78]/g, '')
    .replace(/\r+\n/g, '\n')
    .replace(/[^\n]*\r(?=[^\n])/g, '');
}
