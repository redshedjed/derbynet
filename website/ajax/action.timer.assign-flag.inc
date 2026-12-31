<?php

// $_POST['flag'], $_POST['value']
//
// The change is sent to the timer, and saved in config-timer.json for the next
// time the timer interface starts.  'saved' in the reply is false if it couldn't
// be saved; it's still sent.

require_once('inc/timer-config.inc');

// The timer's settings are for the Administrator, as is the Timer window
if (!have_permission(SET_UP_PERMISSION)) {
  json_not_authorized();
  return true;  // A falsy result would make action.php report "Unrecognized action"
}

try {
  // The pending flag value will get transmitted to the timer as part of the
  // response to the next timer-message.
  execute_once('UPDATE TimerSettings SET pending = :value'
               .' WHERE kind = :kind AND key = :key',
               array(':kind' => 'flag',
                     ':key' => $_POST['flag'],
                     ':value' => $_POST['value']));
} catch (PDOException $p) {
}

json_out('saved', save_timer_config_flag($_POST['flag'], $_POST['value']));
json_success();

?>
