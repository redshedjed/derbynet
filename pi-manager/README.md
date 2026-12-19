# DerbyNet Pi Manager

A Windows app that watches the Raspberry Pis running DerbyNet: their hardware,
network, roles and services, with alarms when something's wrong. It looks after
the Pis only; races are run from DerbyNet itself.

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

## Developing

    npm run typecheck
    npm test                     # the health rules, alarms and settings
    npm run build && node test/e2e.mjs [screenshot-directory]

The last drives the real app against simulated Pis, and needs Docker. They run
the real `derbynet-pi`, with pretend hardware (`test/fake-pi`).

- `src/main/probe.ts`: the script that takes a reading of a Pi
- `src/main/health.ts`: what counts as a problem
- `src/main/monitor.ts`: keeps the readings and alarms up to date
- `src/renderer`: the window
