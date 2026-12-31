<?php @session_start();

require_once('inc/data.inc');
session_write_close();
require_once('inc/banner.inc');
require_once('inc/authorize.inc');
require_once('inc/locked.inc');
require_once('inc/json-current-heat.inc');
require_once('inc/json-timer-state.inc');
require_once('inc/timer-test.inc');

$current = get_running_round();

// $timer_state_status comprises two values. This is just the initial value; the
// page will poll for updates
$timer_state_status = expand_timer_state_status(new TimerState());
?><!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/>
<title>Timer</title>
<?php require('inc/stylesheet.inc'); ?>
<link rel="stylesheet" type="text/css" href="css/mobile.css"/>
<link rel="stylesheet" type="text/css" href="css/timer-settings.css"/>
<link rel="stylesheet" type="text/css" href="css/timer-test.css"/>
<script type="text/javascript" src="js/jquery.js"></script>
<script type="text/javascript" src="js/jquery-migrate.js"></script>
<script type="text/javascript" src="js/mobile.js"></script>
<script type="text/javascript" src="js/ajax-setup.js"></script>
<script type="text/javascript" src="js/modal.js"></script>
<script type="text/javascript" src="js/timer-settings.js"></script>
<script type="text/javascript" src="js/timer-settings-modal.js"></script>
<script type="text/javascript" src="js/timer-test.js"></script>
<script type="text/javascript">
$(function() {
    update_timer_summary(<?php echo json_encode(json_timer_state(), JSON_HEX_TAG | JSON_HEX_AMP); ?>,
                         <?php echo json_encode(json_timer_details(), JSON_HEX_TAG | JSON_HEX_AMP); ?>,
                         <?php echo json_encode(json_current_heat($current), JSON_HEX_TAG | JSON_HEX_AMP); ?>);
});

</script>
</head>
<body>
<?php make_banner('Timer Testing', 'coordinator.php'); ?>
<div class="timer_test_page">

<div id="log_outer" class="card card-accent accent-during">
  <div class="test-control">
    <label for="timer-send-logs">Remote logging:</label>
    <input id="timer-send-logs" type="checkbox" class="flipswitch" <?php
    if (read_raceinfo_boolean('timer-send-logs')) {
      echo " checked='checked'";
    } ?>/>
    <span id="log-location"><?php
        if (!locked_settings()) {
          echo htmlspecialchars(read_raceinfo('timer-log', ''), ENT_QUOTES, 'UTF-8');
        } ?></span>
  </div>

  <div id="log_container">
    <pre id="log_text"></pre>
  </div>
</div>

<div id="timer_summary" class="card card-accent accent-during">
  <img id="timer_summary_icon" src="img/status/unknown.png"/>
  <div id="timer_summary_text">
    <h3 class="card-title">Timer Status</h3>
    <p><b id="timer_status_text">Timer status not yet updated</b></p>
    <div id="timer-details"></div>
    <?php if (have_permission(SET_UP_PERMISSION)) { /* the timer's settings are set-up */ ?>
    <div id="timer_settings_button_div" class="block_buttons">
      <input type="button" value="Timer Settings" onclick="handle_timer_settings_button()"/>
    </div>
    <?php } ?>
  </div>
</div>

<div class="test-control card card-accent accent-during">
  <label for="test-mode">Simulate racing:</label>
  <input id="test-mode" type="checkbox" class="flipswitch" <?php
    if ($current['roundid'] == TIMER_TEST_ROUNDID && $current['now_racing']) {
      echo " checked=\"checked\"";
    } ?>/>
</div>

<div id="now-racing" class="card card-accent accent-during">
  <!-- Set on the Settings page (Track and Timer), the one place for them -->
  <input type="hidden" id="n-lanes" value="<?php echo get_lane_count(); ?>"/>
  <p class="lanes-summary">The track has <b><?php echo get_lane_count(); ?></b> lanes<?php
    if (read_raceinfo_boolean('reverse-lanes')) echo ', numbered in reverse'; ?>.
    <?php if (have_permission(SET_UP_PERMISSION)) { ?>
    <a href="settings.php#timer-group">Change in Settings</a>
    <?php } ?></p>
  <p class="reverse-lanes-hint">If a test heat's lane 1 time shows up under the lane marked
    <?php echo max(get_lane_count(), 1); ?> on the track, the timer numbers lanes the other way:
    tick <b>Number lanes in reverse</b> in Settings.</p>
  <input type="hidden" id="unused-lane-mask" name="unused-lane-mask"
           value="<?php echo read_raceinfo('tt-mask', read_raceinfo('unused-lane-mask', 0)); ?>"/>

  <div class="table-scroll">
  <table id="lanes">
    <tr><th>Lane</th>
        <th>Occupied?</th>
        <th>Time</th>
        <th>Place</th>
    </tr>
  </table>
  </div>

  <div id="start_race_button_div" class="block_buttons hidden">
    <input type="button" value="Start Race" onclick="handle_start_race_button()"/>
  </div>

  <div id="fake_timer_div" class="block_buttons hidden">
    <a class="button_link" href="fake-timer.php" target="_blank">Fake Timer</a>
  </div>

</div><!-- now-racing -->
</div><!-- timer_test_page -->

<?php require('inc/timer-settings-modal.inc'); ?>

</body>
</html>
