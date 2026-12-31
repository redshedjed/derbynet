<?php
// Who hasn't checked in yet, for the Please Check In kiosk
// (kiosks/please-check-in.kiosk) and its switch to another page once everyone
// has (ajax/action.kiosk.check-in-done.inc).

require_once('inc/schema_version.inc');

// Only digits: the kiosk's classids parameter, made safe for SQL
function check_in_classids($classids) {
  if (!is_array($classids)) {
    return array();
  }
  return array_values(array_map('intval', array_filter($classids, 'is_numeric')));
}

// [{class, classid, lastname, firstname}], in den order, of the racers in
// $classids (every den if none) not yet checked in
function racers_not_checked_in($classids) {
  global $db;
  $classids = check_in_classids($classids);
  $sql = 'SELECT class, Classes.classid, lastname, firstname'
      .' FROM RegistrationInfo'
      .' INNER JOIN Classes'
      .' ON RegistrationInfo.classid = Classes.classid'
      .' WHERE NOT passedinspection'
      .(count($classids) > 0 ? ' AND RegistrationInfo.classid IN ('.implode(',', $classids).')' : '')
      .' ORDER BY '
      .(schema_version() >= 2 ? 'Classes.sortorder, ' : '')
      .'class, lastname, firstname';
  return $db->query($sql)->fetchAll(PDO::FETCH_ASSOC);
}

// How many racers in $classids (every den if none) have checked in
function racers_checked_in_count($classids) {
  global $db;
  $classids = check_in_classids($classids);
  return intval(read_single_value('SELECT COUNT(*) FROM RegistrationInfo WHERE passedinspection'
                                  .(count($classids) > 0
                                    ? ' AND classid IN ('.implode(',', $classids).')' : '')));
}

// The names of the dens in $classids, in den order
function check_in_class_names($classids) {
  global $db;
  $classids = check_in_classids($classids);
  if (count($classids) == 0) {
    return array();
  }
  return $db->query('SELECT class FROM Classes WHERE classid IN ('.implode(',', $classids).')'
                    .' ORDER BY '.(schema_version() >= 2 ? 'sortorder, ' : '').'class')
      ->fetchAll(PDO::FETCH_COLUMN);
}
?>
