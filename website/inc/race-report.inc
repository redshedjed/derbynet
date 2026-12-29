<?php
// The Race Day Report (race-report.php): how a day's racing went against the
// Race Plan, for planning next year.  Built from the heat results' times
// (RaceChart.completed), the race-day log (inc/race-log.inc) and the Race Plan
// (inc/playlist.inc).  A re-run heat counts once, at the time of its last run.

require_once('inc/data.inc');
require_once('inc/playlist.inc');
require_once('inc/race-log.inc');

// A gap between heats at least this long counts as a break.
define('RACE_REPORT_GAP_MINUTES', 5);

// 'YYYY-MM-DD HH:MM:SS' -> seconds since the epoch, in the server's zone
function race_report_secs($stamp) {
  $t = strtotime($stamp);
  return $t === false ? null : $t;
}

function race_report_clock($secs) {
  return $secs === null ? '' : date('g:i A', $secs);
}

function race_report_minutes($secs) {
  return $secs === null ? null : round($secs / 60);
}

// "1 hr 5 min", "12 min"
function race_report_duration($secs) {
  if ($secs === null) {
    return '';
  }
  $m = intval(round(abs($secs) / 60));
  if ($m < 60) {
    return $m.' min';
  }
  return intdiv($m, 60).' hr'.($m % 60 ? ' '.($m % 60).' min' : '');
}

// The days with heat results, latest first: [date => number of heats]
function race_report_dates() {
  global $db;
  $dates = array();
  foreach ($db->query('SELECT roundid, heat, MAX(completed) AS t FROM RaceChart'
                      .' WHERE completed IS NOT NULL AND completed <> \'\''
                      .' GROUP BY roundid, heat') as $row) {
    $d = substr($row['t'], 0, 10);
    $dates[$d] = 1 + (isset($dates[$d]) ? $dates[$d] : 0);
  }
  krsort($dates);
  return $dates;
}

function race_report($date) {
  global $db;

  $rounds = array();  // roundid => {class, round, classid}
  foreach ($db->query('SELECT roundid, Rounds.classid, round, class FROM Rounds'
                      .' INNER JOIN Classes ON Rounds.classid = Classes.classid') as $row) {
    $rounds[$row['roundid']] = array('class' => $row['class'],
                                     'round' => intval($row['round']),
                                     'classid' => $row['classid'],
                                     'name' => $row['class'].', Round '.$row['round']);
  }

  // Each heat run that day: [roundid, heat, secs], in time order; and who raced.
  $heats = array();
  $racers_by_round = array();
  $racers = array();
  $heat_time = array();
  $stmt = $db->query('SELECT roundid, heat, racerid, completed FROM RaceChart'
                     .' WHERE completed IS NOT NULL AND completed <> \'\'');
  foreach ($stmt as $row) {
    if (substr($row['completed'], 0, 10) != $date) {
      continue;
    }
    $key = $row['roundid'].'/'.$row['heat'];
    $t = race_report_secs($row['completed']);
    if (!isset($heat_time[$key]) || $t > $heat_time[$key]['secs']) {
      $heat_time[$key] = array('roundid' => $row['roundid'], 'heat' => intval($row['heat']), 'secs' => $t);
    }
    $racers_by_round[$row['roundid']][$row['racerid']] = 1;
    $racers[$row['racerid']] = 1;
  }
  $heats = array_values($heat_time);
  usort($heats, function($a, $b) { return $a['secs'] - $b['secs']; });

  // The log for that day
  $log = array();
  foreach (race_log_entries() as $e) {
    if (substr($e['tstamp'], 0, 10) == $date) {
      $e['secs'] = race_report_secs($e['tstamp']);
      $log[] = $e;
    }
  }
  $have_log = count($log) > 0;

  // The Race Plan: planned starts, by roundid
  $planned = array();
  $plan_order = array();
  $never_made = array();
  $times = race_plan_times();
  try {
    $stmt = $db->query('SELECT queueid, Playlist.classid, round, class FROM Playlist'
                       .' INNER JOIN Classes ON Playlist.classid = Classes.classid'
                       .' ORDER BY seq');
    foreach ($stmt as $row) {
      $time = isset($times[$row['queueid']])
          ? race_report_secs($date.' '.$times[$row['queueid']].':00') : null;
      $found = false;
      foreach ($rounds as $roundid => $r) {
        if ($r['classid'] == $row['classid'] && $r['round'] == $row['round']) {
          $plan_order[] = $roundid;
          $found = true;
          if ($time !== null) {
            $planned[$roundid] = $time;
          }
        }
      }
      if (!$found) {
        // A planned round never made (e.g., a final)
        $never_made[] = array('name' => $row['class'].', Round '.$row['round'], 'planned' => $time);
      }
    }
  } catch (PDOException $p) {
    // No Race Plan
  }
  $rate = race_plan_heats_per_hour();

  // Per round
  $per_round = array();
  foreach ($heats as $h) {
    $id = $h['roundid'];
    if (!isset($per_round[$id])) {
      $per_round[$id] = array('roundid' => $id,
                              'name' => isset($rounds[$id]) ? $rounds[$id]['name'] : 'Round #'.$id,
                              'first' => $h['secs'], 'last' => $h['secs'], 'heats' => 0,
                              'start' => null,
                              'reruns' => 0, 'manual' => 0, 'timer' => 0);
    }
    $per_round[$id]['last'] = $h['secs'];
    $per_round[$id]['heats']++;
  }
  foreach ($log as $e) {
    $id = $e['roundid'];
    if ($id === null || !isset($per_round[$id])) {
      continue;
    }
    if (($e['kind'] == 'racing-on' || $e['kind'] == 'heat-result') &&
        ($per_round[$id]['start'] === null || $e['secs'] < $per_round[$id]['start'])) {
      $per_round[$id]['start'] = $e['secs'];
    }
    if ($e['kind'] == 'heat-rerun') {
      $per_round[$id]['reruns']++;
    } else if ($e['kind'] == 'heat-result' && $e['detail'] == 'manual') {
      $per_round[$id]['manual']++;
    } else if ($e['kind'] == 'heat-result' && $e['detail'] == 'timer') {
      $per_round[$id]['timer']++;
    }
  }
  foreach ($per_round as $id => &$r) {
    if ($r['start'] === null || $r['start'] > $r['first']) {
      // Without the log, the round began some time before its first heat
      // finished; the first heat's finish is the best there is.
      $r['start'] = $r['first'];
      $r['start_from_log'] = false;
    } else {
      $r['start_from_log'] = true;
    }
    $r['racers'] = isset($racers_by_round[$id]) ? count($racers_by_round[$id]) : 0;
    $r['length'] = $r['last'] - $r['start'];
    $r['pace'] = $r['length'] > 0 ? 3600 * $r['heats'] / $r['length'] : null;
    $r['estimate'] = $rate > 0 ? 3600 * $r['heats'] / $rate : null;
    $r['planned'] = isset($planned[$id]) ? $planned[$id] : null;
    $r['late'] = $r['planned'] === null ? null : $r['start'] - $r['planned'];
    $r['in_plan'] = in_array($id, $plan_order);
  }
  unset($r);
  uasort($per_round, function($a, $b) { return $a['start'] - $b['start']; });

  // Planned rounds that weren't raced that day
  $not_raced = array();
  foreach ($plan_order as $id) {
    if (!isset($per_round[$id])) {
      $not_raced[] = array('name' => $rounds[$id]['name'],
                           'planned' => isset($planned[$id]) ? $planned[$id] : null);
    }
  }

  $not_raced = array_merge($not_raced, $never_made);

  // Breaks: gaps between heats of RACE_REPORT_GAP_MINUTES or more, with what
  // the log shows happened in them
  $intervals = array();
  $gaps = array();
  for ($i = 1; $i < count($heats); ++$i) {
    $from = $heats[$i - 1];
    $to = $heats[$i];
    $gap = $to['secs'] - $from['secs'];
    if ($gap < 60 * RACE_REPORT_GAP_MINUTES) {
      $intervals[] = $gap;
      continue;
    }
    $what = array();
    if ($from['roundid'] != $to['roundid']) {
      $what[] = 'Changed rounds: '.$per_round[$from['roundid']]['name']
          .' to '.$per_round[$to['roundid']]['name'];
    }
    $counts = array();
    foreach ($log as $e) {
      if ($e['secs'] < $from['secs'] || $e['secs'] > $to['secs']) {
        continue;
      }
      switch ($e['kind']) {
      case 'racing-off':
        $counts['Racing switched off'] = 1 + @$counts['Racing switched off'];
        break;
      case 'timer-trouble':
        $what[] = 'Timer trouble at '.race_report_clock($e['secs'])
            .($e['detail'] ? ': '.$e['detail'] : '');
        break;
      case 'timer-refused':
        $counts['Timer results refused (racing was off)'] = 1 + @$counts['Timer results refused (racing was off)'];
        break;
      case 'heat-rerun':
        $counts['Heat re-run'] = 1 + @$counts['Heat re-run'];
        break;
      case 'results-deleted':
      case 'round-results-cleared':
        $counts['Results cleared'] = 1 + @$counts['Results cleared'];
        break;
      }
    }
    foreach ($counts as $label => $n) {
      $what[] = $label.($n > 1 ? ' ('.$n.' times)' : '');
    }
    $gaps[] = array('from' => $from['secs'], 'to' => $to['secs'], 'length' => $gap,
                    'what' => $what);
  }
  sort($intervals);
  $typical = count($intervals) > 0 ? $intervals[intdiv(count($intervals), 2)] : null;

  // The day
  $first_heat = count($heats) > 0 ? $heats[0]['secs'] : null;
  $last_heat = count($heats) > 0 ? $heats[count($heats) - 1]['secs'] : null;
  $start = $first_heat;
  foreach ($per_round as $r) {
    if ($r['start'] < $start) {
      $start = $r['start'];
    }
  }
  $span = $last_heat === null ? 0 : $last_heat - $start;
  $break_total = 0;
  foreach ($gaps as $g) {
    $break_total += $g['length'];
  }
  $planned_first = null;
  foreach ($planned as $p) {
    if ($planned_first === null || $p < $planned_first) {
      $planned_first = $p;
    }
  }

  $timer_trouble = array();
  $refused = 0;
  $reruns = 0;
  $manual = 0;
  $by_timer = 0;
  foreach ($log as $e) {
    if ($e['kind'] == 'timer-trouble') {
      $timer_trouble[] = array('secs' => $e['secs'],
                               'round' => ($e['roundid'] !== null && isset($rounds[$e['roundid']]))
                                          ? $rounds[$e['roundid']]['name'] : '',
                               'detail' => $e['detail']);
    } else if ($e['kind'] == 'timer-refused') {
      ++$refused;
    } else if ($e['kind'] == 'heat-rerun') {
      ++$reruns;
    } else if ($e['kind'] == 'heat-result') {
      if ($e['detail'] == 'manual') ++$manual; else ++$by_timer;
    }
  }

  return array(
    'date' => $date,
    'have_log' => $have_log,
    'rate' => $rate,
    'start' => $start,
    'first_heat' => $first_heat,
    'last_heat' => $last_heat,
    'span' => $span,
    'heats' => count($heats),
    'racers' => count($racers),
    'pace' => $span > 0 ? 3600 * count($heats) / $span : null,
    'racing_pace' => $span - $break_total > 0 ? 3600 * count($heats) / ($span - $break_total) : null,
    'typical_heat' => $typical,
    'planned_first' => $planned_first,
    'rounds' => array_values($per_round),
    'not_raced' => $not_raced,
    'gaps' => $gaps,
    'break_total' => $break_total,
    'timer_trouble' => $timer_trouble,
    'refused' => $refused,
    'reruns' => $reruns,
    'manual' => $manual,
    'by_timer' => $by_timer);
}

?>
