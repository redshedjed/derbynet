<?php
// The Race Plan as the Race Dashboard shows it: each planned round in order,
// with its planned start, how far it's got, when it actually started and
// finished, and an estimate of its heats, for projecting the rest of the day.

require_once('inc/playlist.inc');
require_once('inc/race-log.inc');
require_once('inc/json-rounds.inc');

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


function race_plan_minutes($s) {
  if ($s && preg_match('/(\d{1,2}):(\d{2})(?::(\d{2}))?$/', $s, $m)) {
    return intval($m[1]) * 60 + intval($m[2]) + (isset($m[3]) ? intval($m[3]) / 60 : 0);
  }
  return null;
}

// The start time to show for each round in the Race Plan, by roundid (rounds
// not yet scheduled have none):
//   racing now or done:  {'started': true, 'time': 'HH:MM'}, when it started
//   still to race:       {'time': 'HH:MM', 'late': bool}, its planned start or,
//                        if racing is running late, the later time it's now
//                        expected to start (rounded up to 5 minutes).  Never
//                        earlier than planned, and no time for a round without
//                        a planned start.
// Also 'next', the first entry still to race ({'name', 'time', 'late'}), and
// 'up_now', the name of the round racing now if it's in the plan.  Null when
// there's no plan to follow (none, or the interleaved schedule is on).
//
// The expected starts are worked out as on the Race Dashboard's Race Plan card
// (js/coordinator-race-plan.js): the round racing now finishes its remaining
// heats at the plan's rate, then each round starts when the one before it
// ends, but not before its planned time.
function race_plan_start_times() {
  if (use_master_sched()) {
    return null;
  }
  $now_running = get_running_round();
  $rounds = json_all_rounds($now_running);
  $plan = json_race_plan($rounds, $now_running);
  if (empty($plan['entries'])) {
    return null;
  }
  $rate = $plan['heats_per_hour'] > 0 ? $plan['heats_per_hour'] : RACE_PLAN_DEFAULT_HEATS_PER_HOUR;
  $now = race_plan_minutes($plan['now']);

  $by_roundid = array();
  $up_now = null;
  $clock = $now;
  foreach ($plan['entries'] as $e) {
    if ($e['status'] == 'racing' || $e['status'] == 'done') {
      $started = race_plan_minutes($e['actual_start']);
      if ($e['roundid'] !== null && $started !== null) {
        $by_roundid[$e['roundid']] = array('started' => true,
                                           'time' => race_plan_clock($started));
      }
    }
    if ($e['status'] == 'racing') {
      $up_now = $e['class'].', Round '.$e['round'];
      $remaining = max(intval($e['est_heats']) - $e['heats_run'], 0);
      $clock = $now === null ? null : $now + 60 * $remaining / $rate;
    }
  }

  $next = null;
  foreach ($plan['entries'] as $e) {
    if ($e['status'] == 'done' || $e['status'] == 'racing') {
      continue;
    }
    $planned = race_plan_minutes($e['planned']);
    $start = $clock;
    $shown = null;
    if ($planned !== null) {
      $shown = array('time' => race_plan_clock($planned), 'late' => false);
      // A few minutes either way counts as on time (as on the card)
      if ($clock !== null && $clock >= $planned + 3) {
        $shown = array('time' => race_plan_clock(ceil($clock / 5) * 5), 'late' => true);
      }
      $start = $clock === null ? $planned : max($clock, $planned);
    }
    if ($e['roundid'] !== null && $shown !== null) {
      $by_roundid[$e['roundid']] = $shown;
    }
    if ($next === null) {
      $next = array('name' => $e['class'].', Round '.$e['round'],
                    'time' => $shown ? $shown['time'] : null,
                    'late' => $shown ? $shown['late'] : false);
    }
    // When it should finish, for the next one's start (unknown if its size is)
    $clock = ($start === null || $e['est_heats'] === null)
        ? null
        : $start + 60 * max(intval($e['est_heats']) - $e['heats_run'], 0) / $rate;
  }

  return array('rounds' => (object) $by_roundid, 'next' => $next, 'up_now' => $up_now);
}

function race_plan_clock($minutes) {
  $minutes = intval($minutes) % (24 * 60);
  return sprintf('%02d:%02d', intdiv($minutes, 60), $minutes % 60);
}

// For a kiosk's "Show next round" tile: the round racing now, if it's in the
// plan, and the next round in the plan still to race, with the time to show
// for it (race_plan_start_times, above).
function race_plan_next() {
  $starts = race_plan_start_times();
  if ($starts === null || ($starts['up_now'] === null && $starts['next'] === null)) {
    return null;
  }
  return array('up_now' => $starts['up_now'], 'next' => $starts['next']);
}

?>
