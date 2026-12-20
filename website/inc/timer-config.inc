<?php

// Timer settings that the user has changed are kept in config-timer.json, in the
// configuration directory with config-database.inc and config-roles.inc.  The
// timer interface itself starts with its default settings each time, so these
// get sent to it whenever it says HELLO.  They're about the track's hardware, not
// one event, which is why they're not in the database.
//
// The file may be edited by hand.  It's a JSON object, from setting (flag) name
// to value, e.g.:
// {
//     "fasttrack-automatic-gate-release": true,
//     "min-gate-time": 750
// }

require_once('inc/write-config-files.inc');  // For data_folder_file_path

// From the file's content to an array of flag name => value, with values as the
// strings used in timer messages.  Returns false if it can't be understood.
function parse_timer_config($content) {
  if (trim($content) == '') {
    return array();
  }
  $config = json_decode($content, true);
  if (!is_array($config)) {
    return false;
  }
  $flags = array();
  foreach ($config as $flag => $value) {
    if (is_bool($value)) {
      $flags[$flag] = $value ? 'true' : 'false';
    } else if (is_scalar($value)) {
      $flags[$flag] = strval($value);
    }
  }
  return $flags;
}

function read_timer_config() {
  $content = @file_get_contents(data_folder_file_path('config-timer.json'));
  $flags = $content === false ? array() : parse_timer_config($content);
  return $flags === false ? array() : $flags;
}

// Returns true if successful.  Leaves alone a file that it can't understand,
// rather than lose what someone was trying to write there.
function save_timer_config_flag($flag, $value) {
  if (!preg_match('/^[a-z][a-z0-9-]{0,99}$/', $flag) || strlen($value) > 100) {
    return false;
  }
  // Two changes may arrive at once, so hold a lock from reading to writing.
  $file = @fopen(data_folder_file_path('config-timer.json'), 'c+');
  if (!$file) {
    return false;
  }
  $ok = false;
  if (flock($file, LOCK_EX)) {
    $flags = parse_timer_config(stream_get_contents($file));
    if ($flags !== false) {
      $flags[$flag] = $value;
      ksort($flags);
      foreach ($flags as $f => $v) {  // Written as anyone would by hand
        if ($v === 'true' || $v === 'false') {
          $flags[$f] = $v === 'true';
        } else if (strval(intval($v)) === $v) {
          $flags[$f] = intval($v);
        }
      }
      $content = json_encode($flags, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
      if ($content !== false) {
        $content .= "\n";
        $ok = rewind($file) && fwrite($file, $content) === strlen($content)
            && fflush($file) && ftruncate($file, strlen($content));
      }
    }
    flock($file, LOCK_UN);
  }
  fclose($file);
  return $ok;
}

// In the reply to HELLO: the saved settings, for the timer interface to use.
function send_timer_config() {
  foreach (read_timer_config() as $flag => $value) {
    echo '    <assign-flag flag="'.htmlspecialchars($flag, ENT_QUOTES, 'UTF-8').'"'
        .' value="'.htmlspecialchars($value, ENT_QUOTES, 'UTF-8').'"/>'."\n";
  }
}

?>
