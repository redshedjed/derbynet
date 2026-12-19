// Run with: npm test
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkWifi, profile, profileIds, readResult, startJoin } from '../src/main/wifi.ts';

const wifi = { ssid: 'Pack 7', password: 'pinewood1', hidden: false, country: 'US' };

test('Wi-Fi details are checked', () => {
  for (const good of [{}, { password: '' }, { password: 'a'.repeat(63) }, { password: 'f'.repeat(64) }, { ssid: 'Café'.repeat(6) }]) checkWifi({ ...wifi, ...good });
  for (const bad of [{ ssid: '' }, { ssid: 'x'.repeat(33) }, { ssid: 'é'.repeat(17) }, { ssid: 'a\nb' }, { password: 'short' }, { password: 'g'.repeat(64) },
    { password: 'line\nbreak1' }, { password: 'pässword1' }, { country: '' }, { country: 'us' }, { country: '$(reboot)' }]) {
    assert.throws(() => checkWifi({ ...wifi, ...bad }), (e) => e instanceof Error, JSON.stringify(bad));
  }
});

test('a Wi-Fi network is saved as NetworkManager expects', () => {
  const text = profile({ ...wifi, password: ' back\\slash ', hidden: true });
  assert.match(text, /^ssid=80;97;99;107;32;55;$/m);
  assert.match(text, /^psk=\\sback\\\\slash\\s$/m);
  assert.match(text, /^hidden=true$/m);
  assert.doesNotMatch(profile({ ...wifi, password: '' }), /security|psk/);
  assert.equal(profileIds('a').uuid, profileIds('a').uuid);
  assert.notEqual(profileIds('a').file, profileIds('b').file);
  assert.match(profileIds('a').uuid, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

test('a quote in a Wi-Fi name or password can\'t end the script\'s string', () => {
  const script = startJoin({ ...wifi, ssid: '\'; reboot; \'', password: '\'$(reboot)\'' });
  assert.ok(script.includes(`psk='\\''$(reboot)'\\''`));
});

test('how joining went', () => {
  assert.equal(readResult('::root\n', 'x'), null);
  assert.deepEqual(readResult('::root\njoined 10.0.0.7\n', 'x'), { ok: true, text: 'joined x, at 10.0.0.7.' });
  const why = (s: string) => readResult('::root\nfailed Error: Connection activation failed: ' + s, 'x')!;
  assert.equal(why('Secrets were required, but not provided').ok, false);
  assert.match(why('Secrets were required, but not provided').text, /password was refused/);
  assert.match(why('The Wi-Fi network could not be found').text, /can't find/);
  assert.match(why('IP configuration could not be reserved').text, /address/);
});
