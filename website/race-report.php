<?php @session_start();
// The Race Day Report: how a day's racing went against the Race Plan, for
// planning next year.  See inc/race-report.inc.
//
// $_GET['date'] (YYYY-MM-DD): which day; the latest with results if not given.
// $_GET['csv'] = 'rounds' or 'breaks': that table, as a .csv download.

require_once('inc/data.inc');
require_once('inc/authorize.inc');
session_write_close();
require_once('inc/banner.inc');
require_once('inc/race-report.inc');

require_permission(CONTROL_RACE_PERMISSION);

$dates = race_report_dates();
$date = isset($_GET['date']) && isset($dates[$_GET['date']]) ? $_GET['date'] : key($dates);
$report = $date ? race_report($date) : null;

function h($s) {
  return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}

// Late or early, as text: "12 min late", "on time", "5 min early"
function late_text($secs) {
  if ($secs === null) {
    return '';
  }
  if (abs($secs) < 3 * 60) {
    return 'on time';
  }
  return race_report_duration($secs).($secs > 0 ? ' late' : ' early');
}

if (isset($_GET['csv']) && $report) {
  $which = $_GET['csv'] == 'breaks' ? 'breaks' : 'rounds';
  header('Content-Type: text/csv; charset=utf-8');
  header('Content-Disposition: attachment; filename="race-day-'.$which.'-'.$date.'.csv"');
  $out = fopen('php://output', 'w');
  fwrite($out, "\xEF\xBB\xBF");  // So Excel reads it as UTF-8
  if ($which == 'rounds') {
    fputcsv($out, array('Date', 'Round', 'In Race Plan', 'Planned start', 'Actual start',
                        'Minutes late', 'Last heat', 'Minutes', 'Heats', 'Racers',
                        'Heats per hour', 'Estimated minutes', 'Re-runs', 'Entered by hand'));
    foreach ($report['rounds'] as $r) {
      fputcsv($out, array($date, $r['name'], $r['in_plan'] ? 'yes' : 'no',
                          $r['planned'] === null ? '' : date('H:i', $r['planned']),
                          date('H:i', $r['start']),
                          $r['late'] === null ? '' : race_report_minutes($r['late']),
                          date('H:i', $r['last']),
                          race_report_minutes($r['length']),
                          $r['heats'], $r['racers'],
                          $r['pace'] === null ? '' : round($r['pace'], 1),
                          $r['estimate'] === null ? '' : race_report_minutes($r['estimate']),
                          $r['reruns'], $r['manual']));
    }
    foreach ($report['not_raced'] as $r) {
      fputcsv($out, array($date, $r['name'], 'yes',
                          $r['planned'] === null ? '' : date('H:i', $r['planned']),
                          'not raced', '', '', '', '', '', '', '', '', ''));
    }
  } else {
    fputcsv($out, array('Date', 'From', 'To', 'Minutes', 'What happened'));
    foreach ($report['gaps'] as $g) {
      fputcsv($out, array($date, date('H:i', $g['from']), date('H:i', $g['to']),
                          race_report_minutes($g['length']), implode('; ', $g['what'])));
    }
  }
  fclose($out);
  exit(0);
}
?><!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/>
<title>Race Day Report</title>
<?php require('inc/stylesheet.inc'); ?>
<link rel="stylesheet" type="text/css" href="css/race-report.css"/>
<script type="text/javascript" src="js/jquery.js"></script>
</head>
<body>
<?php make_banner('Race Day Report', isset($_GET['back']) ? $_GET['back'] : 'index.php'); ?>
<div class="content page-content race-report">

<?php if (!$report) { ?>
<section class="card card-accent accent-after">
  <h2 class="card-title">Race Day Report</h2>
  <p>There are no heat results yet.  After racing, this page shows how the day
    went against the Race Plan: when each round started and how long it took, the
    breaks, and the pace, to help plan next year.</p>
</section>
<?php } else { $r = $report; ?>

<section class="card card-accent accent-after">
  <h2 class="card-title">The day</h2>
  <?php if (count($dates) > 1) { ?>
  <form method="get" class="rr-date">
    <label for="rr-date">Day</label>
    <select id="rr-date" name="date" onchange="this.form.submit();">
      <?php foreach ($dates as $d => $n) {
        echo '<option value="'.h($d).'"'.($d == $date ? ' selected' : '').'>'
            .h(date('l, F j, Y', strtotime($d))).' ('.$n.' heat'.($n == 1 ? '' : 's').')</option>';
      } ?>
    </select>
    <?php if (isset($_GET['back'])) { echo '<input type="hidden" name="back" value="'.h($_GET['back']).'"/>'; } ?>
  </form>
  <?php } else { ?>
  <p class="rr-dateline"><?php echo h(date('l, F j, Y', strtotime($date))); ?></p>
  <?php } ?>

  <div class="rr-stats">
    <div class="rr-stat"><span class="rr-num"><?php echo $r['heats']; ?></span><span class="rr-label">heats</span></div>
    <div class="rr-stat"><span class="rr-num"><?php echo $r['racers']; ?></span><span class="rr-label">racers</span></div>
    <div class="rr-stat"><span class="rr-num"><?php echo h(race_report_duration($r['span'])); ?></span>
      <span class="rr-label"><?php echo h(race_report_clock($r['start']).' to '.race_report_clock($r['last_heat'])); ?></span></div>
    <div class="rr-stat"><span class="rr-num"><?php echo $r['pace'] === null ? '&ndash;' : round($r['pace']); ?></span><span class="rr-label">heats per hour, overall</span></div>
    <div class="rr-stat"><span class="rr-num"><?php echo $r['racing_pace'] === null ? '&ndash;' : round($r['racing_pace']); ?></span><span class="rr-label">heats per hour, not counting breaks</span></div>
  </div>

  <ul class="rr-notes">
    <?php if ($r['planned_first'] !== null) { ?>
    <li>Racing was planned to start at <?php echo h(race_report_clock($r['planned_first'])); ?>
      and started at <?php echo h(race_report_clock($r['start'])); ?>
      (<?php echo h(late_text($r['start'] - $r['planned_first'])); ?>).</li>
    <?php } ?>
    <li><?php echo count($r['gaps']) == 0
        ? 'No breaks of '.RACE_REPORT_GAP_MINUTES.' minutes or more between heats.'
        : count($r['gaps']).' break'.(count($r['gaps']) == 1 ? '' : 's').' of '
          .RACE_REPORT_GAP_MINUTES.' minutes or more between heats, '
          .h(race_report_duration($r['break_total'])).' in all.'; ?></li>
    <?php if ($r['typical_heat'] !== null) { ?>
    <li>Otherwise a heat took about <?php echo h($r['typical_heat'] >= 90 ? race_report_duration($r['typical_heat']) : round($r['typical_heat']).' seconds'); ?>, start to start.</li>
    <?php } ?>
    <?php if ($r['racing_pace'] !== null) { ?>
    <li class="rr-advice">For next year's Race Plan: <b>Heats per hour</b> of about
      <?php echo round($r['racing_pace']); ?> matches this year's pace
      (the plan used <?php echo $r['rate']; ?>).  Plan any long breaks, like lunch,
      as their own planned start times.</li>
    <?php } ?>
    <?php if (!$r['have_log']) { ?>
    <li class="rr-caveat">There's no race-day log for this day, so start times are
      when each round's first heat finished, and re-runs, timer trouble and heats
      entered by hand aren't known.</li>
    <?php } ?>
  </ul>
</section>

<section class="card card-accent accent-after">
  <h2 class="card-title">Rounds</h2>
  <p class="rr-hint">In the order they started.  Length is from the start to the
    last heat's finish; the estimate is the heats at the Race Plan's
    <?php echo $r['rate']; ?> heats per hour.
    <a href="race-report.php?date=<?php echo h($date); ?>&amp;csv=rounds">Download as CSV</a></p>
  <div class="rr-table-wrap">
  <table class="rr-table">
    <thead><tr>
      <th>Round</th><th>Planned</th><th>Started</th><th></th><th>Finished</th>
      <th class="num">Length</th><th class="num">Estimate</th>
      <th class="num">Heats</th><th class="num">Racers</th><th class="num">Heats/hr</th>
      <?php if ($r['have_log']) { ?><th class="num">Re-runs</th><th class="num">By hand</th><?php } ?>
    </tr></thead>
    <tbody>
    <?php foreach ($r['rounds'] as $rd) {
      $late = late_text($rd['late']);
      $late_class = $rd['late'] === null ? '' : (abs($rd['late']) < 180 ? 'rr-ok' : ($rd['late'] > 0 ? 'rr-late' : 'rr-ok'));
      $over = ($rd['estimate'] !== null && $rd['length'] > $rd['estimate'] * 1.2 && $rd['length'] - $rd['estimate'] >= 180);
    ?>
      <tr>
        <td><?php echo h($rd['name']); ?><?php if (!$rd['in_plan'] && count($r['not_raced']) + count(array_filter($r['rounds'], function($x) { return $x['in_plan']; })) > 0) { echo ' <span class="rr-tag">not in plan</span>'; } ?></td>
        <td><?php echo h(race_report_clock($rd['planned'])); ?></td>
        <td><?php echo h(race_report_clock($rd['start'])); ?></td>
        <td><?php if ($late) { echo '<span class="rr-chip '.$late_class.'">'.h($late).'</span>'; } ?></td>
        <td><?php echo h(race_report_clock($rd['last'])); ?></td>
        <td class="num<?php echo $over ? ' rr-over' : ''; ?>"><?php echo h(race_report_duration($rd['length'])); ?></td>
        <td class="num"><?php echo h(race_report_duration($rd['estimate'])); ?></td>
        <td class="num"><?php echo $rd['heats']; ?></td>
        <td class="num"><?php echo $rd['racers']; ?></td>
        <td class="num"><?php echo $rd['pace'] === null ? '' : round($rd['pace']); ?></td>
        <?php if ($r['have_log']) { ?>
        <td class="num"><?php echo $rd['reruns'] ?: ''; ?></td>
        <td class="num"><?php echo $rd['manual'] ?: ''; ?></td>
        <?php } ?>
      </tr>
    <?php } ?>
    <?php foreach ($r['not_raced'] as $nr) { ?>
      <tr class="rr-not-raced">
        <td><?php echo h($nr['name']); ?></td>
        <td><?php echo h(race_report_clock($nr['planned'])); ?></td>
        <td colspan="<?php echo $r['have_log'] ? 10 : 8; ?>">Not raced this day</td>
      </tr>
    <?php } ?>
    </tbody>
  </table>
  </div>
</section>

<section class="card card-accent accent-after">
  <h2 class="card-title">Breaks</h2>
  <p class="rr-hint">Gaps of <?php echo RACE_REPORT_GAP_MINUTES; ?> minutes or more
    between one heat finishing and the next, and what was going on.
    <?php if (count($r['gaps']) > 0) { ?>
    <a href="race-report.php?date=<?php echo h($date); ?>&amp;csv=breaks">Download as CSV</a>
    <?php } ?></p>
  <?php if (count($r['gaps']) == 0) { ?>
  <p>None.</p>
  <?php } else { ?>
  <div class="rr-table-wrap">
  <table class="rr-table">
    <thead><tr><th>From</th><th>To</th><th class="num">Length</th><th>What happened</th></tr></thead>
    <tbody>
    <?php foreach ($r['gaps'] as $g) { ?>
      <tr>
        <td><?php echo h(race_report_clock($g['from'])); ?></td>
        <td><?php echo h(race_report_clock($g['to'])); ?></td>
        <td class="num"><?php echo h(race_report_duration($g['length'])); ?></td>
        <td><?php echo count($g['what']) ? h(implode('. ', $g['what'])).'.' : '<span class="rr-muted">Nothing recorded</span>'; ?></td>
      </tr>
    <?php } ?>
      <tr class="rr-total"><td colspan="2">Total</td><td class="num"><?php echo h(race_report_duration($r['break_total'])); ?></td><td></td></tr>
    </tbody>
  </table>
  </div>
  <?php } ?>
</section>

<?php if ($r['have_log']) { ?>
<section class="card card-accent accent-after">
  <h2 class="card-title">Timer</h2>
  <ul class="rr-notes">
    <li><?php echo $r['by_timer']; ?> heat result<?php echo $r['by_timer'] == 1 ? '' : 's'; ?> from the timer,
      <?php echo $r['manual']; ?> entered by hand, and
      <?php echo $r['reruns']; ?> re-run<?php echo $r['reruns'] == 1 ? '' : 's'; ?>.</li>
    <?php if ($r['refused'] > 0) { ?>
    <li><?php echo $r['refused']; ?> time<?php echo $r['refused'] == 1 ? '' : 's'; ?> the timer sent
      results while racing was switched off (a car run outside a heat, or racing not switched on).</li>
    <?php } ?>
    <?php if (count($r['timer_trouble']) == 0) { ?>
    <li>The timer reported no trouble.</li>
    <?php } ?>
  </ul>
  <?php if (count($r['timer_trouble']) > 0) { ?>
  <div class="rr-table-wrap">
  <table class="rr-table">
    <thead><tr><th>Time</th><th>Round</th><th>Trouble</th></tr></thead>
    <tbody>
    <?php foreach ($r['timer_trouble'] as $t) { ?>
      <tr><td><?php echo h(race_report_clock($t['secs'])); ?></td>
          <td><?php echo h($t['round']); ?></td>
          <td><?php echo h($t['detail']); ?></td></tr>
    <?php } ?>
    </tbody>
  </table>
  </div>
  <?php } ?>
</section>
<?php } ?>

<?php } ?>
</div>
</body>
</html>
