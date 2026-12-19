# DerbyNet Pi Manager

A Windows app that watches the Raspberry Pis running DerbyNet: their hardware,
network, roles and services, with alarms when something's wrong. It can also
open a terminal on a Pi, edit its settings file, change its roles, set the sync
password on all of them, update it, restart it, and have a standby take over as
the server. It looks after the Pis only; races are run from
DerbyNet itself.

It connects to each Pi over SSH, from a laptop on the same network. Nothing
extra runs on the Pis. A Pi whose DerbyNet is older than `derbynet-pi status
--json` can still be watched, in less detail.

## Running it

Needs [Node.js](https://nodejs.org) 24 or later.

    cd pi-manager
    npm install
    npm start

First save the login your Pis share (Settings), then **Add a Pi** and **Search
this network**, or type an address. A Pi can have its own login instead.
Passwords are stored on the laptop, encrypted for your Windows login.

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
- `src/main/monitor.ts`: keeps the readings and alarms up to date
- `src/main/commands.ts`: the scripts behind the controls; `jobs.ts` runs them
- `src/renderer`: the window
