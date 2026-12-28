<?php
// The race-day log (inc/race-log.inc), oldest first, with each entry's class
// and round, for the Race Plan's actual times and the race day report.

require_once('inc/race-log.inc');

if (!have_permission(CONTROL_RACE_PERMISSION) && !have_permission(SET_UP_PERMISSION)) {
  json_not_authorized();
  return true;
}

$rounds = array();
foreach ($db->query('SELECT roundid, round, class FROM Rounds'
                    .' INNER JOIN Classes ON Rounds.classid = Classes.classid') as $row) {
  $rounds[$row['roundid']] = array('class' => $row['class'], 'round' => intval($row['round']));
}

$entries = array();
foreach (race_log_entries() as $e) {
  $entry = array('seq' => intval($e['seq']),
                 'time' => $e['tstamp'],
                 'kind' => $e['kind'],
                 'roundid' => $e['roundid'] === null ? null : intval($e['roundid']),
                 'heat' => $e['heat'] === null ? null : intval($e['heat']),
                 'detail' => $e['detail']);
  if ($entry['roundid'] !== null && isset($rounds[$entry['roundid']])) {
    $entry['class'] = $rounds[$entry['roundid']]['class'];
    $entry['round'] = $rounds[$entry['roundid']]['round'];
  }
  $entries[] = $entry;
}
json_out('race-log', $entries);
?>
