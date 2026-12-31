<?php

require_once('inc/sql-script.inc');

// If we're working with an unmigrated GPRM database, we may need to create a
// kiosk table.
function create_kiosk_table() {
  run_sql_script('kiosk-table');
}

// Compute a string that acts as the "address" for the kiosk that invoked the
// current page.
function address_for_current_kiosk() {
  // The Kiosks table in the database has a field for the address, and another
  // for the name.  Both are displayed to the race coordinator.  The address is
  // what identifies the kiosk; the name is just a convenience for the user.
  //
  // The kiosk browser can include an 'id' or 'address' parameter which allows
  // an arbitrary string to be used as the address identifier.
  $addr = "";
  if (isset($_GET['address'])) {
    $addr = $_GET['address'];
  } else if (isset($_SESSION['address'])) {
    $addr = $_SESSION['address'];
  }
  if ($addr === "") {
    if (isset($_SERVER['REMOTE_PORT'])) {
      $port = $_SERVER['REMOTE_PORT'];
    } else {
      // Randomness in the address!!
      $port = rand(100, 200);
    }
    $addr = $_SERVER['REMOTE_ADDR'].'+'.$port;
    $_SESSION['address'] = $addr;
  }
  return $addr;
}

// Each display's number, for one that hasn't been given a name yet: "Kiosk 3".
// A display is known by its address -- a Raspberry Pi's serial number (from
// installer/rpi/kiosk.sh), or a browser's address and port, kept for its
// session.  The first time an address is seen it gets the next number, kept
// in RaceInfo (kiosk-numbers, JSON {address: number}), so the number is the
// display's own: never shared, and the same each time the device reconnects.
function kiosk_number($addr) {
  $numbers = json_decode(read_raceinfo('kiosk-numbers', '{}'), true);
  if (!is_array($numbers)) {
    $numbers = array();
  }
  if (!isset($numbers[$addr])) {
    $numbers[$addr] = count($numbers) == 0 ? 1 : max($numbers) + 1;
    write_raceinfo('kiosk-numbers', json_encode($numbers));
  }
  return $numbers[$addr];
}

// The identify screen shows this, to match a screen to its row on the Kiosk
// Dashboard.  (The name is historical: this used to be a made-up two-word
// name.)
function madlib_string($addr) {
  return 'Kiosk '.kiosk_number($addr);
}

// Whether a display plays track-camera replays over its page is one of the
// page's settings ('replays', like 'wifi_qr'), chosen on the Kiosk Dashboard
// and in the Scene Editor, so a scene can turn replays on and off.  (It used to
// belong to the location, in the Kiosk Editor: see migrate_location_replays.)
// (Which cameras a kiosk streams belongs to the kiosk itself: see
// cameras_for_kiosk() in inc/replay.inc.)
function page_shows_replays($parameters_json) {
  $params = json_decode($parameters_json, true);
  return is_array($params) && !empty($params['replays']);
}

// $page (a Kiosks or SceneKiosk page, perhaps with '#{json}' parameters, and
// for Kiosks perhaps a leading '!') with replays switched on
function page_with_replays($page) {
  $bang = '';
  if (substr($page, 0, 1) == '!') {
    $bang = '!';
    $page = substr($page, 1);
  }
  $ex = explode('#', $page, 2);
  $params = count($ex) > 1 ? json_decode($ex[1], true) : array();
  if (!is_array($params)) {
    $params = array();
  }
  $params['replays'] = true;
  return $bang.$ex[0].'#'.json_encode($params);
}

// Once: a location ticked "Show replays" in the Kiosk Editor (before that
// moved to the page's settings) has replays switched on for the kiosks named
// for it, and in every scene that gives it a page.
function migrate_location_replays() {
  global $db;
  $locations = json_decode(read_raceinfo('kiosk-locations', '[]'), true);
  if (!is_array($locations)) {
    return;
  }
  $changed = false;
  foreach ($locations as &$loc) {
    if (empty($loc['replays'])) {
      continue;
    }
    try {
      foreach (array('Kiosks' => 'name', 'SceneKiosk' => 'kiosk_name') as $table => $col) {
        $stmt = $db->prepare('SELECT DISTINCT page FROM '.$table.' WHERE '.$col.' = :name'
                             .' AND page IS NOT NULL AND page <> \'\'');
        $stmt->execute(array(':name' => $loc['name']));
        $upd = $db->prepare('UPDATE '.$table.' SET page = :new'
                            .' WHERE '.$col.' = :name AND page = :old');
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $page) {
          $upd->execute(array(':new' => page_with_replays($page),
                              ':name' => $loc['name'], ':old' => $page));
        }
      }
    } catch (PDOException $p) {
      // No such table yet: nothing to carry over there
    }
    unset($loc['replays']);
    $changed = true;
  }
  unset($loc);
  if ($changed) {
    write_raceinfo('kiosk-locations', json_encode(array_values($locations)));
  }
}

// Splits $row['page'] into separate ['page'] and ['parameters'] fields.  Since
// PHP doesn't distinguish between an empty array and an empty (json) object, we
// return a json string as 'parameters', and leave it for the client to parse.
function parse_kiosk_params(&$row) {
  $ex = explode('#', $row['page'], 2);
  if (count($ex) > 1) {
    $row['page'] = $ex[0];
    $row['parameters'] = $ex[1];
  } else {
    $row['parameters'] = '{}';
  }
  $row['page'] = current_kiosk_page($row['page']);
}

// Kiosk pages that have been removed or renamed, and what to show instead: scenes and
// kiosks in an older database may still name them.
function current_kiosk_page($page) {
  $replaced = array('derbynet.kiosk' => 'welcome.kiosk',
                    'qrcode.kiosk' => 'welcome.kiosk',
                    'scale-MPH.kiosk' => 'now-racing-table.kiosk',
                    'now-racing.kiosk' => 'now-racing-table.kiosk',
                    'now-racing-columnar.kiosk' => 'now-racing-side-by-side.kiosk',
                    'now-racing-columnar-reversed.kiosk' =>
                        'now-racing-side-by-side-reversed.kiosk');
  if (preg_match('#^(kiosks[/\\\\])([^/\\\\]+)$#', $page, $m) && isset($replaced[$m[2]])) {
    return $m[1].$replaced[$m[2]];
  }
  return $page;
}

// Searches the Kiosks table, if there is one, for an entry for the given kiosk
// address.  If there's a page assigned for this client, returns that.
// Otherwise, returns a RaceInfo entry for the default kiosk page, if there is
// one (there won't be: obsolete feature); otherwise, returns the identify.kiosk
// page.
//
// Returns an array with a 'page' key and optionally 'name' (of the kiosk) and
// 'parameters' (a json string); 'replays', from those parameters (see
// page_shows_replays); and 'cameras', the track cameras it streams,
// [{name, device}] (see cameras_for_kiosk()).
function kiosk_page($addr) {
  global $db;
  require_once('inc/replay.inc');
  migrate_location_replays();
  do {  // Retry loop to allow for having to create the table
    $retry = false;
    try {
      $stmt = $db->prepare('SELECT page, name FROM Kiosks WHERE address = :address');
      $stmt->execute(array(':address' => $addr));
      $row = $stmt->fetch(PDO::FETCH_ASSOC);
      $stmt->closeCursor();
      if ($row) {
        $row['reload'] = false;
        if (!isset($row['name'])) {
          $row['name'] = '';
        }
        $row['cameras'] = cameras_for_kiosk($addr);
        if (@$row['page'][0] == '!') {
          $row['page'] = substr($row['page'], 1);
          $row['reload'] = true;
          $stmt = $db->prepare('UPDATE Kiosks SET last_contact = '.time()
                               .', page = :page'
                               .' WHERE address = :address');
          $stmt->execute(array(':address' => $addr,
                               ':page' => $row['page']));
        } else {
          $stmt = $db->prepare('UPDATE Kiosks SET last_contact = '.time()
                               .' WHERE address = :address');
          $stmt->execute(array(':address' => $addr));
        }
        if (@$row['page']) {
          parse_kiosk_params($row);
          $row['replays'] = page_shows_replays($row['parameters']);
          return $row;
        }
        // else row exists, but no page set
      } else {
        // No row exists
        $stmt = $db->prepare('INSERT INTO Kiosks(address, page, last_contact)'
                             .' VALUES(:address, :page, '.time().')');
        $stmt->execute(array(':address' => $addr,
                             ':page' => 'kiosks'.DIRECTORY_SEPARATOR.'identify.kiosk'));
      }
    } catch (PDOException $p) {
      if (is_no_such_table_exception($p)) {
        create_kiosk_table();
        $retry = true;
      } else {
        echo "SQL error code ".$p->getCode()."\n";
        echo $p;
      }
    }
  } while ($retry);
  // Return global kiosk-page RaceInfo setting, or identify.kiosk.
  return array('page' => read_raceinfo('kiosk-page',
                                       'kiosks'.DIRECTORY_SEPARATOR.'identify.kiosk'),
               'parameters' => '{}',
               'reload' => false,
               'replays' => false,
               'cameras' => cameras_for_kiosk($addr));
}

function mark_kiosk_for_reload($addr) {
  global $db;
  try {
    $stmt = $db->prepare('UPDATE Kiosks SET page = \'!\' || page'
                         .' WHERE address = :address'
                         .' AND SUBSTR(page, 1, 1) <> \'!\'');
    $stmt->execute(array(':address' => $addr));
  } catch (PDOException $p) {
  }
}

function mark_all_kiosks_for_reload() {
  global $db;
  try {
    $stmt = $db->prepare('UPDATE Kiosks SET page = \'!\' || page'
                         .' WHERE SUBSTR(page, 1, 1) <> \'!\'');
    $stmt->execute();
  } catch (PDOException $p) {
  }
}

// Returns an array of entries, one for each currently-active kiosk.
// Each entry is {address, name, page, parameters, last_contact, stations,
// devices, cameras}, where stations describes any track camera, photo stand or
// replay display it runs: [{kind, name, status, connected, devices}] (see
// kiosk_stations()); devices names the cameras it has; and cameras lists the
// track cameras it streams, [{name, device}] (see cameras_for_kiosk()).
function all_kiosks() {
  global $db;
  require_once('inc/replay.inc');
  migrate_location_replays();
  $kiosks = array();
  $clients = array();
  try {
    $clients = replay_clients();
  } catch (PDOException $p) {
  }
  try {
    drop_old_kiosks();
    // Information for "old" kiosks remains in the database but we filter out
    // those we haven't heard from in 60 seconds.
    $stmt = $db->query('SELECT address, name, page, last_contact'
                       .' FROM Kiosks'
                       .' WHERE '.time().' - last_contact < 60'
                       .' ORDER BY '
                       .'     CASE name WHEN \'Main\' THEN \'\' ELSE name END,'
                       .'        address, last_contact');
    foreach ($stmt as $row) {
      if (@$row['page'][0] == '!') {
        $row['page'] = substr($row['page'], 1);
        $row['reload'] = true;
      } else {
        $row['reload'] = false;
      }
      parse_kiosk_params($row);
      $kiosks[] = array('name' => $row['name'] ? $row['name'] : '',
                        'address' => $row['address'],
                        'madlib' => madlib_string($row['address']),
                        'last_contact' => $row['last_contact'],
                        'page' => $row['page'],
                        'reload' => $row['reload'],
                        'age' => time() - $row['last_contact'],
                        // parse_kiosk_params() put the JSON string here
                        'parameters' => $row['parameters'],
                        'stations' => kiosk_stations($row['address'], $clients),
                        'devices' => kiosk_devices($row['address'], $clients),
                        'cameras' => cameras_for_kiosk($row['address']));
    }
  } catch (PDOException $p) {
    // Most likely: no kiosks table.
    // One will be created if a kiosk actually connects.
  }
  return $kiosks;
}

// What to call the kiosk at $address: its assigned name, or its number
// ("Kiosk 427"), whether or not it's connected now
function kiosk_display_name($address) {
  global $db;
  try {
    $stmt = $db->prepare('SELECT name FROM Kiosks WHERE address = :address');
    $stmt->execute(array(':address' => $address));
    $name = $stmt->fetchColumn();
    $stmt->closeCursor();
    if ($name) {
      return $name;
    }
  } catch (PDOException $p) {
  }
  return madlib_string($address);
}

function all_kiosk_pages_with_prefix($prefix) {
  $entries = array();
  if (is_dir($prefix)) {
    $dh = opendir($prefix);
    if ($dh !== false) {
      while (($entry = readdir($dh)) !== FALSE) {
        if (substr($entry, -6) == ".kiosk") {
          $brief = substr($entry, 0, -6);
          $entries[] = array('brief' => $brief,
                             'full' => $prefix.DIRECTORY_SEPARATOR.$entry);
        }
      }
      closedir($dh);
    }
  }

  sort($entries);

  return $entries;
}

function remove_prefixes($prefix, $entries) {
  $prefix_length = strlen($prefix);
  foreach ($entries as &$entry) {
    if (substr_compare($entry['full'], $prefix, 0, $prefix_length) == 0) {
      $entry['full'] = substr($entry['full'], $prefix_length);
    }
  }
  return $entries;
}

// Returns all the available kiosk pages from the global or per-instance /kiosks directories
function all_kiosk_pages() {
  $configdir = isset($_SERVER['DERBYNET_CONFIG_DIR']) ? $_SERVER['DERBYNET_CONFIG_DIR'] : 'local';
  return remove_prefixes(dirname($_SERVER['SCRIPT_FILENAME']).DIRECTORY_SEPARATOR,
                         array_merge(all_kiosk_pages_with_prefix(
                                       dirname($_SERVER['SCRIPT_FILENAME']).DIRECTORY_SEPARATOR.'kiosks'),
                                     all_kiosk_pages_with_prefix($configdir.DIRECTORY_SEPARATOR.'kiosks')));
}

// Kiosk panes that don't have focus may not check in as often as expected.
// This function deletes "old" kiosks that haven't made contact for an hour
// (3600 seconds) -- mainly this would be kiosks from testing that we don't want
// to remain in the database on race day.
//
// Note that all_kiosks(), above, separately filters out kiosks that haven't
// made contact much more recently.
function drop_old_kiosks() {
  global $db;
  $stmt = $db->query('DELETE FROM Kiosks WHERE '.time().' - last_contact > 3600');
}
?>
