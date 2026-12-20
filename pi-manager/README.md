# DerbyNet Pi Manager

A Windows app that watches the Raspberry Pis running DerbyNet: their hardware,
network, roles and services, with alarms when something's wrong. It can also
show a Pi's screen and control it, open a terminal on it, edit its settings file, change its roles, set the sync
password on all of them, put them on a Wi-Fi network, update them, restart them or shut them all down, and have
a standby take over as the server. **Manage > Pre-race check** goes through what
should be ready before racing. It looks after the Pis only; races are run from
DerbyNet itself.

It connects to each Pi over SSH, from a laptop on the same network. Nothing
extra runs on the Pis, except while you're watching a screen. A Pi whose DerbyNet is older than `derbynet-pi status
--json` can still be watched, in less detail.

## Running it

Needs [Node.js](https://nodejs.org) 24 or later.

    cd pi-manager
    npm install
    npm start

First save the login your Pis share (Settings), then **Add a Pi** and **Search
this network**, or type an address. A Pi can have its own login instead.
Passwords are stored on the laptop, encrypted for your Windows login.

**Without a router:** plug a Pi into the laptop, or both into a network switch. They
give themselves addresses (169.254...) that the search finds; Windows may take a minute
or so to do it. Pis already in the list are found again by themselves.

## Seeing the screens

Each Pi with a desktop has a small picture of its screen on its card, taken every
half a minute. Click it to see the screen live, with your mouse and keyboard working
there too (tick **View only** to keep hands off). This needs `grim` and `wayvnc`,
which DerbyNet's `setup.sh` installs, so update the Pi if there's no picture.
Without `wayvnc` you get a new picture every few seconds instead.

The live view goes through the same encrypted SSH connection as everything else.
`wayvnc` runs only while you're watching, and never listens on the network.

## Joining a Wi-Fi network

**Manage > Join a Wi-Fi network** puts all the Pis that are online, or the ones you
tick, on a network. One goes first, so a mistyped password doesn't take them all off
the air, and a Pi that can't join goes back to the network it was on. The Pis remember
the network, and prefer it from then on.

A Pi without an Ethernet cable moves to the new network, so put the laptop on it too.
It needs Raspberry Pi OS 12 (Bookworm) or later, and doesn't do networks that ask for
a user name, or for you to agree to something on a web page.

## Security

- Logins are encrypted for your Windows login, and never shown by the app.
- The app remembers each Pi's identity when it's added, and won't log in to something
  else at its address. The first time, it can't know, so add Pis on a network you trust.
- Anyone who can use this app on your laptop can control the Pis, so lock the laptop.
- See also [Roles and passwords](../docs/roles-and-passwords.md).

## Making the .exe

    npm run package

This makes `release/DerbyNet Pi Manager <version>.exe`: one file that runs on any
64-bit Windows PC without installing anything. It isn't signed, so Windows may
warn the first time it's run: choose **More info**, then **Run anyway**. Settings
are kept in `%APPDATA%\DerbyNet Pi Manager`, not beside the .exe.

## Developing

    npm run typecheck
    npm test                     # the health rules, alarms and settings
    npm run build && node test/e2e.mjs [screenshot-directory]
    node test/e2e-controls.mjs [screenshot-directory]

To run those two on the packaged app, set `PI_MANAGER_EXE` to the full path of the
.exe in `release/win-unpacked`.

The last two drive the real app against simulated Pis, and need Docker. The Pis run
the real `derbynet-pi`, with pretend hardware (`test/fake-pi`).

- `src/main/probe.ts`: the script that takes a reading of a Pi
- `src/main/health.ts`: what counts as a problem
- `src/main/discovery.ts`: finds Pis on the network
- `src/main/monitor.ts`: keeps the readings and alarms up to date
- `src/main/commands.ts`: the scripts behind the controls; `jobs.ts` runs them
- `src/main/wifi.ts`: joining a Wi-Fi network
- `src/main/screens.ts`: pictures of the screens, and the live view
- `src/shared/check.ts`: the pre-race check
- `src/renderer`: the window
