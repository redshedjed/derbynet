<?php
// action.php?action=kiosk.check-in-done&address=...
//
// Sent by a display showing Please Check In (kiosks/please-check-in.kiosk)
// once everyone it lists has checked in, when it was set (on the Kiosk
// Dashboard, or by a scene) to switch to another page then: its 'then'
// parameter.  Kiosks don't log in, so nothing is taken on trust: the switch is
// made only if that display is showing Please Check In with a 'then' page, and
// everyone it lists really has checked in.  The display keeps its common
// settings (Wi-Fi codes, next round, replays) on the new page, and picks the
// page up at its next poll, as with any change from the Kiosk Dashboard.

require_once('inc/kiosks.inc');
require_once('inc/please-check-in.inc');

$address = isset($_POST['address']) ? $_POST['address'] : '';

$stmt = $db->prepare('SELECT page FROM Kiosks WHERE address = :address');
$stmt->execute(array(':address' => $address));
$page = $stmt->fetchColumn();
$stmt->closeCursor();

$row = array('page' => $page === false ? '' : ltrim($page, '!'));
parse_kiosk_params($row);
$params = json_decode($row['parameters'], true);
if (!is_array($params)) {
  $params = array();
}
$then = isset($params['then']) ? str_replace('\\', '/', $params['then']) : '';

if ($address === '' || $page === false
    || str_replace('\\', '/', $row['page']) != 'kiosks/please-check-in.kiosk') {
  json_failure('not-check-in', 'That display isn\'t showing Please Check In.');
} else if ($then === '' || !preg_match('#^(local/)?kiosks/[A-Za-z0-9_.-]+\.kiosk$#', $then)) {
  json_failure('no-then', 'That display stays on Please Check In.');
} else if (count(racers_not_checked_in(isset($params['classids']) ? $params['classids'] : array())) > 0) {
  json_failure('not-done', 'Not everyone has checked in.');
} else {
  $kept = array();
  foreach (array('wifi_qr', 'next_round', 'replays') as $key) {
    if (!empty($params[$key])) {
      $kept[$key] = true;
    }
  }
  $new_page = str_replace('/', DIRECTORY_SEPARATOR, $then)
      .(count($kept) > 0 ? '#'.json_encode($kept) : '');
  $stmt = $db->prepare('UPDATE Kiosks SET page = :page WHERE address = :address');
  $stmt->execute(array(':page' => $new_page, ':address' => $address));
  // (The scene stays current: switching was part of what it asked for.)
  json_success();
}
?>
