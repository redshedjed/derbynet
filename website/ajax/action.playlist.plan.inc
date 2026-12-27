<?php

// The Race Plan's timing (see inc/playlist.inc):
// $_POST['queueid'] and $_POST['start'] ('10:45', or '' to clear): an entry's planned start
// $_POST['heats_per_hour']: how fast heats go, for the estimates

if (!have_permission(SET_UP_PERMISSION)) {
  json_not_authorized();
  return true;
}

require_once('inc/playlist.inc');

$ok = true;
if (isset($_POST['queueid']) && isset($_POST['start'])) {
  if (!write_race_plan_time($_POST['queueid'], trim($_POST['start']))) {
    json_failure('bad_time', "Not a time of day: ".$_POST['start']);
    $ok = false;
  }
}
if ($ok && isset($_POST['heats_per_hour'])) {
  $rate = intval($_POST['heats_per_hour']);
  if ($rate < 1 || $rate > 600) {
    json_failure('bad_rate', "Heats per hour should be between 1 and 600.");
    $ok = false;
  } else {
    write_raceinfo('race-plan-heats-per-hour', $rate);
  }
}
if ($ok) {
  json_success();
}
?>
