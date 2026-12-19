// The saved list of Pis, logins and settings.  Passwords are encrypted with
// the Windows login (Electron's safeStorage) and never leave the main process.

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, type Login, type Settings } from '../shared/types.ts';

export interface SavedLogin { username: string; secret: string }

export interface SavedPi {
  id: string;
  host: string;
  label: string;
  login: SavedLogin | null;    // null: the default
  hostKey: string;
  serial: string;
  hostname: string;
  addresses: string[];         // where it was last seen
}

interface Saved { version: 1; defaults: SavedLogin; pis: SavedPi[]; settings: Settings }

export interface Crypt { encrypt(s: string): string; decrypt(s: string): string }

export class Store {
  data: Saved;
  private file: string;
  private crypt: Crypt;

  constructor(file: string, crypt: Crypt) {
    this.file = file;
    this.crypt = crypt;
    this.data = { version: 1, defaults: { username: '', secret: '' }, pis: [], settings: structuredClone(DEFAULT_SETTINGS) };
    if (existsSync(file)) {
      try {
        const saved = JSON.parse(readFileSync(file, 'utf8')) as Saved;
        this.data = { ...this.data, ...saved, settings: {
          ...this.data.settings, ...saved.settings,
          limits: { ...this.data.settings.limits, ...saved.settings?.limits },
        } };
      } catch (e) {
        // Keep the unreadable file, rather than write over it
        renameSync(file, file + '.unreadable');
        console.error('Settings could not be read; starting afresh.', e);
      }
    }
  }

  save(): void {
    // By way of a second file, so a crash can't leave half of one
    writeFileSync(this.file + '.new', JSON.stringify(this.data, null, 2));
    renameSync(this.file + '.new', this.file);
  }

  /** A blank password keeps the one saved before. */
  seal(login: Login, previous: SavedLogin | null): SavedLogin {
    return {
      username: login.username.trim(),
      secret: login.password !== '' ? this.crypt.encrypt(login.password) : previous?.secret ?? '',
    };
  }

  open(saved: SavedLogin): Login {
    let password = '';
    try {
      if (saved.secret) password = this.crypt.decrypt(saved.secret);
    } catch {
      // Saved under a different Windows login: as if there were no password
    }
    return { username: saved.username, password };
  }

  loginFor(pi: SavedPi): Login {
    return this.open(pi.login ?? this.data.defaults);
  }
}
