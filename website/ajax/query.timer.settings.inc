<?php

require_once('inc/json-timer-state.inc');

// A 'pending' value is a change the user has made that hasn't yet been sent to
// the timer.  'value' is what the timer last reported.

$devices = array();
$flags = array();  // Keyed by flag name
$port_pending = false;
$device_pending = false;
try {
  $stmt = $db->prepare('SELECT kind, key, type, value, description, pending'
                       .' FROM TimerSettings ORDER BY settingid');
  $stmt->execute(array());
  foreach ($stmt as $row) {
    if ($row['kind'] == 'flag') {
      // A flag with a pending change can briefly have two rows: the pending one,
      // and a newer one with the value the timer just reported.
      $name = $row['key'];
      $pending = isset($row['pending']) ? $row['pending']
        : (isset($flags[$name]['pending']) ? $flags[$name]['pending'] : null);
      $flags[$name] = array('name' => $name,
                            'type' => $row['type'],
                            'value' => $row['value'],
                            'description' => $row['description']);
      if (isset($pending)) {
        $flags[$name]['pending'] = $pending;
      }
    } else if ($row['kind'] == 'device') {
      $devices[] = array('name' => $row['key'],
                         'description' => $row['description']);
    } else if ($row['kind'] == 'ports') {  // comma-separated list
      $ports = $row['value'];
      $port_pending = $port_pending || isset($row['pending']);
    } else if ($row['kind'] == 'pending-device') {
      $device_pending = true;
    }
  }
} catch (PDOException $p) {
}

if (isset($ports)) {
  json_out('ports', $ports);
}
json_out('devices', $devices);
json_out('flags', array_values($flags));
json_out('timer-details', json_timer_details());
json_out('port-pending', $port_pending);
json_out('device-pending', $device_pending);

?>
