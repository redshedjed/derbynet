// The shell commands behind the controls.  Values from the window are checked
// here, since they end up in scripts that run as root.

import { ROLES } from '../shared/types.ts';

export const quote = (s: string) => '\'' + s.replaceAll('\'', '\'\\\'\'') + '\'';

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

const FIND_CONF = `
CONF=/boot/firmware/derbynet.conf
[ -f /boot/firmware/config.txt ] || CONF=/boot/derbynet.conf
[ -f "$CONF" ] || { echo "There is no $CONF: run DerbyNet's setup.sh on this Pi first." ; exit 1 ; }
`;
const CONF = FIND_CONF + `put() {  # put NAME, with the value in VALUE
    awk -v name="$1" '
        function line() { print name "=\\"" ENVIRON["VALUE"] "\\"" ; done = 1 }
        { sub(/\\r$/, "") }
        index($0, name "=") == 1 { if (!done) line() ; next }
        { print }
        END { if (!done) line() }' "$CONF" > "$CONF.new" && mv -f "$CONF.new" "$CONF" && sync || exit 1
}
`;

function checkSyncPassword(password: string): void {
  if (!SYNC_PASSWORD.test(password)) {
    throw new Error('A sync password needs 4 to 64 letters, digits, or these: _ . @ % + = : , -');
  }
}

export function setSyncPassword(password: string): string {
  checkSyncPassword(password);
  return CONF + `VALUE=${quote(password)} put SYNC_PASSWORD`;
}

export function setRoles(roles: string[], syncPassword: string): string {
  const list = checkRoles(roles).join(' ');
  if (syncPassword !== '') checkSyncPassword(syncPassword);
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
const FIND_REPO = `
REPO=""
for d in "$HOME/derbynet" "$HOME"/*/ "$HOME"/*/*/ ; do
    [ -e "$d/.git" ] && [ -d "$d/website" ] && [ -d "$d/installer" ] && { REPO=$(cd "$d" && pwd) ; break ; }
done
`;

// Only one git fetch at a time: the update window's check may still be running
// when the update starts, and git gives up at once if another has the repository.
const FETCH_LOCK = '"$(git rev-parse --git-dir)/pi-manager.lock"';

function checkBranch(branch: string): void {
  if (branch !== '' && !BRANCH.test(branch)) throw new Error('That isn\'t a branch name: ' + branch);
}

/** Prints "<branch> <commits behind> <files that matter to a Pi> <commit>", or why not. Run by the login's own user. */
export function checkUpdate(branch: string): string {
  checkBranch(branch);
  return `export GIT_TERMINAL_PROMPT=0` + FIND_REPO + `
[ -n "$REPO" ] || { echo "No DerbyNet source checkout" >&2 ; exit 1 ; }
cd "$REPO" || exit 1
BRANCH=${quote(branch)}
[ -n "$BRANCH" ] || BRANCH=$(git branch --show-current)
[ -n "$BRANCH" ] || { echo "It isn't on a branch" >&2 ; exit 1 ; }
timeout 40 flock ${FETCH_LOCK} git fetch -q origin 2>/dev/null || { echo "Can't reach GitHub" >&2 ; exit 1 ; }
git rev-parse -q --verify "origin/$BRANCH" >/dev/null || { echo "GitHub has no branch $BRANCH" >&2 ; exit 1 ; }
echo "$BRANCH $(git rev-list --count "HEAD..origin/$BRANCH") $(git diff --name-only HEAD "origin/$BRANCH" -- . ':!pi-manager' ':!testing' ':!docs' ':!.github' | wc -l) $(git rev-parse HEAD)"`;
}

const TEMPLATE = 'installer/rpi/derbynet-pi.conf';
export const READY_MARK = '::ready', VERSION_MARK = '::version ';

/**
 * Updates DerbyNet from GitHub, as the login's own user.  setup.sh calls sudo
 * many times over many minutes, so this needs a terminal (a pty): sudo
 * remembers the password for a terminal, and the loop keeps it remembered.
 * The password is sent once READY_MARK shows that echoing is off.
 */
export function update(branch: string): string {
  checkBranch(branch);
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
${FIND_REPO}[ -n "$REPO" ] || { echo "No DerbyNet source checkout in $HOME. Set this Pi up by hand first." ; exit 1 ; }
cd "$REPO" || exit 1
echo "Updating $REPO, now at $(git log -1 --format="%h %s")"
# The template does nothing once a Pi is set up, but is easily mistaken for the real derbynet.conf
if ! git diff --quiet HEAD -- ${TEMPLATE} ; then
    git diff HEAD -- ${TEMPLATE} > "$HOME/derbynet-pi.conf.changes"
    git checkout -q HEAD -- ${TEMPLATE}
    echo "Put back ${TEMPLATE}, which is only a template. What had been changed in it is in ~/derbynet-pi.conf.changes."
fi
CHANGES=$(git status --porcelain --untracked-files=no)
[ -z "$CHANGES" ] || { echo "Files here have been changed by hand, so it was left alone:" ; echo "$CHANGES" ; exit 1 ; }
# Something else may be using git too, such as someone logged in: give it a little while
for TRY in 1 2 3 4 5 6 ; do
    OUT=$(LC_ALL=C flock -w 60 ${FETCH_LOCK} git fetch origin 2>&1) && break
    case "$OUT" in
        ""|*".lock': File exists"*) WHY="Something else on this Pi is using git in $REPO. Try again in a minute. If it keeps happening, restart this Pi, then delete the .lock file named above." ;;
        *) WHY="Couldn't fetch from GitHub. Does this Pi have internet access?" ; TRY=6 ;;
    esac
    [ "$TRY" = 6 ] && { echo "$OUT" ; echo "$WHY" ; exit 1 ; }
    [ "$TRY" = 1 ] && echo "Waiting for another git command on this Pi to finish..."
    sleep 3
done
[ -z "$OUT" ] || echo "$OUT"
BRANCH=${quote(branch)}
if [ -n "$BRANCH" ] ; then git checkout "$BRANCH" || exit 1 ; fi
git merge --ff-only "@{upstream}" || { echo "Couldn't update branch $(git branch --show-current)." ; exit 1 ; }
echo "Now at $(git log -1 --format="%h %s")"
bash installer/rpi/setup.sh </dev/null || { echo "setup.sh failed." ; exit 1 ; }
echo "${VERSION_MARK}$(git rev-parse HEAD)"
`);
}

/**
 * Opens derbynet.conf in nano as root, then offers to apply it.  Needs a pty.
 * As with update(), the password is sent once READY_MARK shows.
 */
export const EDIT_CONFIG = 'bash -c ' + quote(`
stty -echo
echo "${READY_MARK}"
IFS= read -r PW
if ! sudo -n true 2>/dev/null ; then
    printf "%s\\n" "$PW" | sudo -S -p "" -v || { echo "This login can't use sudo, or its password is wrong." ; exit 1 ; }
fi
unset PW
stty echo
exec sudo TERM="$TERM" bash -c ` + quote(FIND_CONF + `
command -v nano >/dev/null || { echo "nano isn't installed on this Pi." ; exit 1 ; }
BEFORE=$(cksum < "$CONF")
nano "$CONF"
if [ "$(cksum < "$CONF")" = "$BEFORE" ] ; then echo "No changes were saved." ; exit ; fi
sync
echo "Saved $CONF."
echo
echo "Applying it restarts DerbyNet's services on this Pi, including the race timer's."
echo "(Starting or stopping the kiosk needs the Pi to be restarted.)"
read -r -p "Apply it now? [y/N] " ANSWER
case "$ANSWER" in
    [Yy]*) derbynet-pi apply && echo "Applied." ;;
    *) echo "Not applied. It takes effect when the Pi restarts, or with Actions > Apply roles again." ;;
esac
`));

/** Terminal output as plain text: no colours, and progress bars as they ended up. */
export function plain(text: string): string {
  return text
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>78]/g, '')
    .replace(/\r+\n/g, '\n')
    .replace(/[^\n]*\r(?=[^\n])/g, '');
}
