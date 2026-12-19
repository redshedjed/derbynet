<?php
// Settings (RaceInfo items) that only someone who can set up the race may
// read: passwords, keys, and addresses that can have passwords in them.

require_once('inc/authorize.inc');

function private_settings() {
  return array('camera-sources',       // network cameras' addresses
               'mobile-checkin-key',   // lets a phone check racers in
               'ballot_password',
               'visitor-wifi-password',
               'video-hub-url');
}

// Leaves out of $settings (itemkey => itemvalue) what this session may not read
function readable_settings($settings) {
  if (!have_permission(SET_UP_PERMISSION)) {
    foreach (private_settings() as $key) {
      unset($settings[$key]);
    }
  }
  return $settings;
}
?>
