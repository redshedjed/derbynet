<?php

// The race-day log: a timestamped record of what happened while racing, kept
// for the Race Plan's actual times and the end-of-race report.  (The older
// Events table is no longer written; see inc/events.inc.)
//
// Each entry has a kind, and the roundid and heat it concerns, if any:
//
//   racing-on, racing-off     The "Racing" switch, with the current heat.
//   round-selected            A round became the current round.
//   round-closed              No round is current any more.
//   heat-result               A heat's results were saved; detail is 'timer'
//                             or 'manual'.
//   round-finished            The last heat of a round has its results.
//   heat-rerun                A heat's results were discarded to run it again.
//   heat-reinstated           A discarded heat's results were put back.
//   results-deleted           Results deleted; heat is null for a whole round.
//   round-results-cleared     A round's results cleared to race it again.
//   timer-trouble             The timer reported a problem; detail says what.
//   timer-refused             The timer sent results while racing was off.
//
// Clearing all results (a fresh start) clears the log too.

require_once('inc/sql-script.inc');

function race_log_create_table() {
  run_sql_script('race-log-table');
}

function race_log($kind, $roundid = null, $heat = null, $detail = null) {
  global $db;
  if ($roundid == TIMER_TEST_ROUNDID) {
    return;
  }
  if ($roundid !== null && $roundid < 0) {
    $roundid = null;
    $heat = null;
  }
  if ($detail !== null) {
    $detail = mb_substr($detail, 0, 250);
  }
  for ($attempt = 0; $attempt < 2; ++$attempt) {
    try {
      $stmt = $db->prepare('INSERT INTO RaceLog(tstamp, kind, roundid, heat, detail)'
                           .' VALUES('.dbnow_expr().', :kind, :roundid, :heat, :detail)');
      $stmt->execute(array(':kind' => $kind,
                           ':roundid' => $roundid,
                           ':heat' => $heat,
                           ':detail' => $detail));
      return;
    } catch (PDOException $p) {
      if ($attempt == 0 && is_no_such_table_exception($p)) {
        race_log_create_table();
      } else {
        // The log is a convenience: never let it get in the way of racing.
        return;
      }
    }
  }
}

// After a heat's results are saved: log it, and log the round's finish if
// that was its last heat still to run.
function race_log_heat_result($roundid, $heat, $source) {
  if ($roundid == TIMER_TEST_ROUNDID || !$roundid || $roundid < 0) {
    return;
  }
  race_log('heat-result', $roundid, $heat, $source);
  $remaining = read_single_value('SELECT COUNT(*) FROM RaceChart'
                                 .' WHERE roundid = :roundid'
                                 .'  AND finishtime IS NULL AND finishplace IS NULL',
                                 array(':roundid' => $roundid));
  if ($remaining == 0) {
    race_log('round-finished', $roundid);
  }
}

function race_log_clear() {
  global $db;
  try {
    $db->exec('DELETE FROM RaceLog');
  } catch (PDOException $p) {
    // No table yet: nothing to clear.
  }
}

// Returns the log entries, oldest first.
function race_log_entries() {
  global $db;
  try {
    $stmt = $db->query('SELECT seq, tstamp, kind, roundid, heat, detail'
                       .' FROM RaceLog ORDER BY seq');
    return $stmt->fetchAll(PDO::FETCH_ASSOC);
  } catch (PDOException $p) {
    return array();
  }
}

?>
