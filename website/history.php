<?php @session_start(); ?>
<?php
require_once('inc/data.inc');
require_once('inc/authorize.inc');
session_write_close();
require_once('inc/banner.inc');
require_once('inc/schema_version.inc');
require_once('inc/events.inc');
require_once('inc/lane-bias.inc');
require_once('inc/history-formatter.inc');

if (isset($_GET['debug'])) {
  $debug_history_entries = true;
}

require_permission(SET_UP_PERMISSION);  // Administrator

?><!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/>
<title>Race History</title>
<?php require('inc/stylesheet.inc'); ?>
<style type="text/css">
/* Lane bias: the verdict, then the figures behind it, opened on a click */
details.lane-bias summary {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
  list-style: none;
}
details.lane-bias summary::-webkit-details-marker {
  display: none;
}
details.lane-bias summary::before {
  content: "";
  flex: none;
  width: 0.45em;
  height: 0.45em;
  border-right: 2px solid var(--color-text-muted);
  border-bottom: 2px solid var(--color-text-muted);
  transform: rotate(-45deg);
  transition: transform 150ms ease;
}
details.lane-bias[open] summary::before {
  transform: rotate(45deg);
}
details.lane-bias table {
  margin: var(--space-3) 0 var(--space-2) 0;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
details.lane-bias table td {
  text-align: right;
  padding: var(--space-1) var(--space-3);
  border-bottom: 1px solid var(--gray-200);
}
details.lane-bias table td:first-child {
  text-align: left;
  font-weight: var(--weight-semibold);
}
details.lane-bias p {
  margin: var(--space-1) 0;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
.lane-bias-warning {
  color: var(--color-danger);
  font-weight: var(--weight-semibold);
}

/* Events timeline: each event is two rows, a small line with the heat and
   when (event-identifier), then what happened (event-explanation). */
table.event-history {
  width: 100%;
  border-collapse: collapse;
}
table.event-history td {
  border: 0;
  text-align: left;
  vertical-align: top;
  padding: 2px var(--space-3);
}
table.event-history tr.event-identifier td {
  padding-top: var(--space-3);
  border-top: 1px solid var(--gray-200);
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
table.event-history tr.event-identifier td:first-child:not(:empty) {
  font-weight: var(--weight-semibold);
  color: var(--color-brand);
}
table.event-history tr.event-identifier td:nth-child(2) {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
/* (The third column, for a turnaround time, is always empty) */
table.event-history tr.event-identifier td:nth-child(3) {
  display: none;
}
table.event-history tr.event-explanation td {
  padding-top: 0;
  padding-bottom: var(--space-3);
}
table.event-history tr.event.irregular td {
  background: var(--color-danger-bg);
}
/* With ?debug: what the formatter made of each entry */
.history-debug {
  background: var(--gray-100);
}
.history-debug-error {
  background: var(--color-danger-bg);
  font-weight: var(--weight-semibold);
}
.history-debug-note {
  background: var(--color-warning-bg);
}
</style>
</head>
<body>
<?php
make_banner('Retrospective');
$bias = lane_bias_analysis();
?>
<div class="content page-content">

<section class="card card-accent accent-after">
<h2 class="card-title">Lane bias</h2>

<?php
  if (empty($bias)) {
    echo "<p>There isn't enough evidence to assess lane bias.</p>\n";
  } else {
?>
  <details class="lane-bias">
    <summary><?php
    if ($bias['biased']) {
      echo "<span class='lane-bias-warning'>The track lanes appear to be biased, with 90% confidence.</span>";
    } else {
      echo "There is no evidence of significant lane bias.";
    }
    ?></summary>
    <table><?php lane_bias_analysis(true); ?></table>
<?php
    echo "    <p>F statistic is ".sprintf("%5.3f", $bias['f-statistic'])." with df1=".$bias['df1']." and df2=".$bias['df2']."</p>\n";
    echo "    <p>Critical value for F statistic is ".sprintf("%5.3f", $bias['critical-value'])."</p>\n";
?>
  </details>
<?php } ?>
</section>

<section class="card card-accent accent-after">
<h2 class="card-title">Events timeline</h2>

<table class="event-history">
<?php
  if (schema_version() < PER_SUBGROUP_AWARDS_SCHEMA) {
    require('inc/old-history.inc');
  } else {
    $formatter = new HistoryActionFormatter;
    $history = $db->prepare('SELECT * FROM ActionHistory ORDER BY received');
    $history->execute();
    foreach ($history as $action) {
      $formatter->SetAction($action['request']);
      $curr_heat = $formatter->CurrentHeatString();
      $step = $formatter->Process();
      if (!empty($step)) {
        $irregular = '';
        echo "<tr class='event $irregular event-identifier'>";
        echo "<td>";
        echo $curr_heat;
        echo "</td>";
        echo "<td>".$action['received']."</td>";
        echo "<td>"./* turnaround time */"</td>";
        echo "</tr>\n";
        echo "<tr class='event $irregular event-explanation'><td colspan='3'>$step</td>";
        echo "</tr>\n";
      }
    }
  }
?>
</table>
</section>

</div> <!-- content -->
</body>
</html>
