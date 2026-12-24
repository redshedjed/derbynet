<?php
// The visitor Wi-Fi (Settings, Visitor Wi-Fi) as QR codes: the Join Wi-Fi
// kiosk shows them full size, and any kiosk with "Show Wi-Fi QR codes" ticked
// shows them in a corner (inc/kiosk-poller.inc, js/kiosk-poller.js).

require_once('inc/data.inc');
require_once('inc/locked.inc');

// The standard Wi-Fi QR code: WIFI:T:WPA;S:name;P:password;; (T:nopass for an
// open network), with \ ; , : " escaped by a backslash
function visitor_wifi_qr_escape($s) {
  return preg_replace('/([\\\\;,:"])/', '\\\\$1', $s);
}

// {name, password, qr (the Wi-Fi QR code's text, or '' if no network is set),
//  site (DerbyNet's address, for the second code)}
function visitor_wifi_codes() {
  $name = read_raceinfo('visitor-wifi-name', '');
  $password = read_raceinfo('visitor-wifi-password', '');
  $qr = '';
  if ($name !== '') {
    $qr = 'WIFI:T:'.($password === '' ? 'nopass' : 'WPA')
        .';S:'.visitor_wifi_qr_escape($name).';'
        .($password === '' ? '' : 'P:'.visitor_wifi_qr_escape($password).';')
        .';';
  }
  $urls = preferred_urls(/* use_https */ false);
  return array('name' => $name,
               'password' => $password,
               'qr' => $qr,
               'site' => $urls[0]);
}
?>
