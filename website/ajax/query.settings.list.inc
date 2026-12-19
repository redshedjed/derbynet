<?php
require_once('inc/private-settings.inc');

$settings = array();
if (have_permission(SET_UP_PERMISSION)) {
  $settings['db-connection'] = $db_connection_string;
}

if (isset($_GET['key'])) {
  $stmt = $db->prepare('SELECT itemvalue FROM RaceInfo WHERE itemkey = :key');
  foreach (explode(',', $_GET['key']) as $key) {
    $stmt->execute(array(':key' => $key));
    $settings[$key] = $stmt->fetch(PDO::FETCH_NUM)[0];
  }
} else {
  $stmt = $db->prepare('SELECT itemkey, itemvalue FROM RaceInfo');
  $stmt->execute(array());
  foreach ($stmt as $row) {
    $settings[$row['itemkey']] = $row['itemvalue'];
  }
}

json_out('settings', (object) readable_settings($settings));

?>
