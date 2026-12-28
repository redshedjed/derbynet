<?php
// The Race Plan as the Race Dashboard shows it: each planned round in order,
// with its planned start, how far it's got, when it actually started and
// finished, and an estimate of its heats, for projecting the rest of the day.

require_once('inc/playlist.inc');
require_once('inc/race-log.inc');

// $rounds is from json_all_rounds(); $now_running from get_running_round().
function json_race_plan(&$rounds, &$now_running) {
  global $db;

  try {
    $entries = $db->query('SELECT queueid, seq, Playlist.classid, Playlist.round,'
                          .' bucket_limit, bucketed, n_times_per_lane, class, constituents'
                          .' FROM Playlist INNER JOIN Classes'
                          .' ON Playlist.classid = Classes.classid'
                          .' ORDER BY seq')->fetchAll(PDO::FETCH_ASSOC);
  } catch (PDOException $p) {
    return array('entries' => array());
  }

  $by_class_round = array();
  foreach ($rounds as $r) {
    $by_class_round[$r['classid'].'/'.$r['round']] = $r;
  }

  // When each round started: when racing was first switched on for it, or its
  // first heat result, by the race-day log.  For rounds raced before there was
  // a log, the first heat result's time.
  $started = array();
  try {
    foreach ($db->query('SELECT roundid, MIN(tstamp) AS t FROM RaceLog'
                        .' WHERE kind IN (\'racing-on\', \'heat-result\')'
                        .'  AND roundid IS NOT NULL'
                        .' GROUP BY roundid') as $row) {
      $started[$row['roundid']] = $row['t'];
    }
  } catch (PDOException $p) {
    // No log yet
  }
  $first_last = array();
  foreach ($db->query('SELECT roundid, MIN(completed) AS first, MAX(completed) AS last'
                      .' FROM RaceChart'
                      .' WHERE completed IS NOT NULL AND completed <> \'\''
                      .' GROUP BY roundid') as $row) {
    $first_last[$row['roundid']] = $row;
  }

  $subgroups = array();
  foreach ($db->query('SELECT classid, COUNT(*) AS n FROM Ranks GROUP BY classid') as $row) {
    $subgroups[$row['classid']] = intval($row['n']);
  }

  $nlanes = intval(get_lane_count());
  $times = race_plan_times();
  $current_roundid = isset($now_running['roundid']) ? $now_running['roundid'] : -1;

  $result = array();
  foreach ($entries as $e) {
    $r = @$by_class_round[$e['classid'].'/'.$e['round']];
    $roundid = $r ? $r['roundid'] : null;
    $heats_scheduled = $r ? intval($r['heats_scheduled']) : 0;
    $heats_run = $r ? intval($r['heats_run']) : 0;

    if ($roundid !== null && $roundid == $current_roundid) {
      $status = 'racing';
    } else if ($heats_scheduled > 0 && $heats_run >= $heats_scheduled) {
      $status = 'done';
    } else if ($heats_run > 0) {
      $status = 'paused';  // Started, but not the current round
    } else if ($r && !empty($r['next-round'])) {
      $status = 'next';
    } else {
      $status = 'waiting';
    }

    $actual_start = null;
    $actual_end = null;
    if ($roundid !== null) {
      if (isset($started[$roundid])) {
        $actual_start = $started[$roundid];
      } else if (isset($first_last[$roundid])) {
        $actual_start = $first_last[$roundid]['first'];
      }
      if ($status == 'done' && isset($first_last[$roundid])) {
        $actual_end = $first_last[$roundid]['last'];
      }
    }

    // Estimated heats: the schedule's, once there is one; else every racer
    // (checked in, else registered, else the number a final takes) running
    // each lane the planned number of times.  (Same as js/playlist.js.)
    $est_heats = null;
    if ($heats_scheduled > 0) {
      $est_heats = $heats_scheduled;
    } else if ($nlanes > 0) {
      $per_lane = $e['n_times_per_lane'] > 0 ? intval($e['n_times_per_lane']) : 1;
      if ($r && ($r['passed'] > 0 || $r['roster_size'] > 0)) {
        $racers = $r['passed'] > 0 ? intval($r['passed']) : intval($r['roster_size']);
      } else {
        $buckets = 1;
        if ($e['bucketed']) {
          if ($e['round'] == 1 && !empty($e['constituents'])) {
            $buckets = count(explode(',', $e['constituents']));
          } else if (isset($subgroups[$e['classid']])) {
            $buckets = $subgroups[$e['classid']];
          }
        }
        $racers = intval($e['bucket_limit']) * $buckets;
      }
      if ($racers > 0) {
        $est_heats = max($racers, $nlanes) * $per_lane;
      }
    }

    $result[] = array(
      'queueid' => intval($e['queueid']),
      'roundid' => $roundid === null ? null : intval($roundid),
      'class' => $e['class'],
      'round' => intval($e['round']),
      'planned' => isset($times[$e['queueid']]) ? $times[$e['queueid']] : null,
      'status' => $status,
      'heats_scheduled' => $heats_scheduled,
      'heats_run' => $heats_run,
      'est_heats' => $est_heats,
      'actual_start' => $actual_start,
      'actual_end' => $actual_end);
  }

  return array('entries' => $result,
               'heats_per_hour' => race_plan_heats_per_hour(),
               // The database's clock, which stamps the log and the results
               'now' => read_single_value('SELECT '.dbnow_expr()));
}

?>
