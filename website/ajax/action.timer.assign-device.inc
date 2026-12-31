<?php

// $_POST['device'], empty for no choice

// The timer's settings are for the Administrator, as is the Timer window
if (!have_permission(SET_UP_PERMISSION)) {
  json_not_authorized();
  return true;  // A falsy result would make action.php report "Unrecognized action"
}

try {
  execute_once('INSERT INTO TimerSettings(kind, pending)'
               .' VALUES(:kind, :value)',
               array(':kind' => 'pending-device',
                     ':value' => $_POST['device']));
} catch (PDOException $p) {
}

json_success();
?>
