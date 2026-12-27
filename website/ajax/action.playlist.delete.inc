<?php

// $_POST['queueid']

if (have_permission(SET_UP_PERMISSION)) {
  $stmt = $db->prepare('DELETE FROM Playlist WHERE queueid = :queueid');
  $stmt->execute(array(':queueid' => $_POST['queueid']));
  require_once('inc/playlist.inc');
  write_race_plan_time($_POST['queueid'], '');  // its planned start, if any

  json_success();
} else {
  json_not_authorized();
}

?>