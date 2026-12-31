<?php session_start(); ?>
<?php
require_once('inc/data.inc');
require_once('inc/authorize.inc');
session_write_close();
require_once('inc/banner.inc');
require_once('inc/partitions.inc');

require_permission(CONTROL_RACE_PERMISSION);  // running the race

$warn_no_timer = warn_no_timer();

?><!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/>
<title>Race Coordinator Page</title>
<link rel="stylesheet" type="text/css" href="css/jquery-ui.min.css"/>
<?php require('inc/stylesheet.inc'); ?>
<link rel="stylesheet" type="text/css" href="css/mobile.css"/>
<script type="text/javascript" src="js/jquery.js"></script>
<script type="text/javascript" src="js/jquery-migrate.js"></script>
<script type="text/javascript" src="js/ajax-setup.js"></script>
<script type="text/javascript" src="js/jquery-ui.min.js"></script>
<link rel="stylesheet" type="text/css" href="css/coordinator.css"/>
<script type="text/javascript" src="js/mobile.js"></script>
<script type="text/javascript" src="js/dashboard-ajax.js"></script>
<script type="text/javascript" src="js/modal.js"></script>
<script type="text/javascript" src="js/coordinator-controls.js"></script>
<script type="text/javascript" src="js/coordinator-poll.js"></script>
<script type="text/javascript" src="js/coordinator-race-plan.js"></script>
<script type="text/javascript" src="js/timer-alive.js"></script>
<script type="text/javascript">
    var g_use_subgroups = <?php echo use_subgroups() ? "true" : "false"; ?>;
    // Changing rounds (Repeat Round, Delete Round, Unschedule Heats) and the
    // timer and replay settings are for the Administrator
    var g_is_admin = <?php echo have_permission(SET_UP_PERMISSION) ? "true" : "false"; ?>;
</script>
</head>
<body>
<?php make_banner('Race Dashboard'); ?>

<div class="double_control_column">
  <div id="not-racing-warning" class="hidden"><!-- "Next:", from update_next_step --></div>
  <div id="now-racing-group" class="scheduling_control_group">
    <p>Waiting for poll.coordinator query...</p>
  </div>
  <div id="notifications" class="hidden">
    <img src="img/cancel-20.png" onclick="clear_notifications()"/>
  </div>
</div>

<!-- The heat controls, the timer and the replay, side by side; then the Race
     Plan, the whole width -->
<div class="control_strip">

  <div class="control_group heat_control_group">
    <div id="start_race_button_div" class="hidden">
      <input type="button" class="btn btn-success" value="Start Race" onclick="handle_start_race_button()"/>
    </div>
    <div class="centered_flipswitch">
      <input type="checkbox" class="flipswitch" name="is-currently-racing" id="is-currently-racing"
        checked="checked"
        data-on-text="Racing" data-off-text="Not Racing"/>
    </div>
    <!-- What the switch does, for its current position (coordinator-poll.js) -->
    <p id="racing-hint" class="racing_hint"></p>

    <!-- Last Heat | Next Heat, then Manual Results | Re-Run -->
    <div class="heat_buttons">
      <div id="prev_heat_button" class="btn btn-secondary heat-arrow" role="button"
           title="Go back to the heat before this one" onclick="handle_previous_heat_button()">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
             stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>
        <span>Last Heat</span>
      </div>

      <div id="skip_heat_button" class="btn btn-secondary heat-arrow" role="button"
           title="Move on to the next heat" onclick="handle_skip_heat_button()">
        <span>Next Heat</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
             stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
      </div>
    </div>
    <div class="heat_buttons">
      <input type="button" id="manual_results_button" class="btn btn-secondary" value="Manual Results"
        onclick="on_manual_results_button_click(<?php echo !$warn_no_timer ? "true" : "false"; ?>)" />
      <input type="button" id="rerun-button" class="btn btn-secondary" value="Re-Run"
             data-rerun="none"
             onclick="handle_rerun(this);"/>
    </div>
  </div>

  <div class="control_group timer_control_group">
  <?php if (!$warn_no_timer) { ?>
    <p>Not monitoring timer state</p>
   <?php } else { ?>
    <div class="status_icon">
      <img id="timer_status_icon" src="img/status/unknown.png"/>
    </div>
    <h3 class="card-title">Timer</h3>
    <p><b id="timer_status_text">Timer status not yet updated</b></p>
    <p class="status_detail">The track has <span id="lane_count">an unknown number of</span> lane(s).</p>
    <div id='timer-test' class="status_buttons">
      <?php if (have_permission(SET_UP_PERMISSION)) { /* the Timer window and settings are set-up */ ?>
      <a class="btn btn-secondary btn-sm" href="#" onclick="open_timer_window(); return false;">Timer</a>
      <?php } ?>
      <a class='btn btn-secondary btn-sm' href='timer-test.php'>Test</a>
      <?php if (have_permission(SET_UP_PERMISSION)) { ?>
      <a class='btn btn-secondary btn-sm' href='settings.php#timer-group'>Settings</a>
      <?php } ?>
      <a class='btn btn-secondary btn-sm' href='fake-timer.php' target='_blank'
         title='Race without a timer: a page that acts as the timer (keep its tab open)'>Fake Timer</a>
    </div>
   <?php } ?>
  </div>

  <div class="control_group replay_control_group">
    <div class="status_icon">
      <img id="replay_status_icon" src="img/status/unknown.png"/>
    </div>
    <h3 class="card-title">Replay</h3>
    <p><b id="replay_status">Remote replay status not yet updated</b></p>
    <div class="status_buttons">
      <span id="test_replay">
        <input type="button" class="btn btn-secondary btn-sm" value="Trigger Replay" onclick="handle_test_replay();"/>
      </span>
      <?php if (have_permission(SET_UP_PERMISSION)) { ?>
      <a class="btn btn-secondary btn-sm" href="settings.php#cameras-group">Settings</a>
      <?php } ?>
    </div>
  </div>

</div>

<!-- The rounds, in Race Plan order, then any not in the plan, then the
     finished ones folded away.  A line per round, with its Load Round button;
     click a round for its other buttons. (js/coordinator-poll.js) -->
<div class="plan_area">
  <section id="playlist-group" class="control_group rounds_list">
    <div class="rounds_heading">
      <h3 class="card-title" id="rounds-title">Race Plan</h3>
      <p class="section_note" id="rounds-note">The rounds, in the order they race.  <b>Load Round</b>
        brings one up (racing stays off until you turn it on); when a round finishes, the
        Race Plan starts the next.</p>
    </div>
    <div id="race-plan-view"></div>
    <div id="master-schedule-group" class="master_schedule_group"></div>
    <div id="plan-rounds-group" class="scheduling_control_group"></div>
    <p id="other-rounds-heading" class="rounds_subheading hidden">Not in the Race Plan</p>
    <div id="ready-to-race-group" class="scheduling_control_group"></div>
    <div id="not-yet-scheduled-group" class="scheduling_control_group"></div>
    <button type="button" id="done-racing-fold" class="rounds_fold hidden"
            onclick="toggle_finished_rounds()" aria-expanded="false">
      <img src="img/triangle_east.png" alt=""/>Finished rounds (<span data-name="count">0</span>)</button>
    <div id="done-racing-group" class="scheduling_control_group"></div>
    <div class="playlist_buttons">
      <div id="playlist-start">
        <input type="button" class="btn btn-success btn-sm" value="Start Race Plan" onclick="handle_start_playlist();"/>
      </div>
      <?php if (have_permission(SET_UP_PERMISSION)) { /* editing it is set-up */ ?>
      <a class='btn btn-secondary btn-sm' href='playlist.php'>Edit Race Plan</a>
      <?php } ?>
    </div>
  </section>
</div>

<?php require_once('inc/ajax-failure.inc'); ?>

<div id='manual_results_modal' class="modal_dialog hidden block_buttons">
  <form>
    <input type="hidden" name="action" value="result.write"/>
    <table></table>
    <input type="button"
           id="discard-results"
           onclick='handle_discard_results_button();'
           value="Discard Results"/>
    <input type="submit" value="Change"/>
    <!-- If the timer or a gate let us down, the replay helps judge the finish -->
    <input type="button" id="manual-results-replay" value="Show Replay"
      onclick='handle_test_replay();'/>
    <input type="button" value="Cancel"
      onclick='close_modal("#manual_results_modal");'/>
  </form>
</div>

<div id='skip_unraced_modal' class="modal_dialog hidden block_buttons">
  <h3>This heat has no results</h3>
  <p><span id="skip_unraced_heat">This heat</span> has no times: none came from the
    timer and none were entered by hand.  If you move on, it stays unraced, and
    its racers get no result for it until it is run.</p>
  <form>
    <input type="button" class="btn btn-primary" value="Enter Times by Hand"
      onclick='close_modal("#skip_unraced_modal"); on_manual_results_button_click(false);'/>
    <input type="submit" class="btn btn-danger" value="Skip Without Results"/>
    <input type="button" value="Cancel"
      onclick='close_modal("#skip_unraced_modal");'/>
  </form>
</div>

<div id='unschedule_modal' class="modal_dialog hidden block_buttons">
  <p>Round <span id="unschedule_round"></span> for <span id="unschedule_class"></span>
       has a schedule, but no heats have been run.  If you want to add or remove racers,
       you need to delete the schedule for this round.  Is that what you would like to do?</p>
  <form>
    <input type="submit" value="Unschedule Heats"/>
    <input type="button" value="Cancel"
      onclick='close_modal("#unschedule_modal");'/>
  </form>
</div>

                                                                                            
<div id="purge_modal" class="modal_dialog wide_modal block_buttons hidden">
    <div id="purge_modal_inner">
  <form>
    <h3><span id="purge_round_name"></span> Round <span id="purge_round_no"></span></h3>
    <p>This round has <span id="purge_results_count"></span> heat(s) with results.</p>
    <input type="submit" value="Purge Results"/>

    <p>&nbsp;</p>
    <input type="button" value="Cancel"
        onclick='close_modal("#purge_modal");'/>
  </form>
    </div>
</div>

<div id="purge_confirmation_modal" class="modal_dialog block_buttons hidden">
  <form>
    <p>You are about to purge all the race results for this round.
       This operation cannot be undone.
       Are you sure that's what you want to do?</p>

    <input type="submit" value="Purge Results"/>

    <p>&nbsp;</p>
    <input type="button" value="Cancel"
      onclick='close_secondary_modal("#purge_confirmation_modal");'/>
  </form>
</div>
                                                                                            
<div id='delete_round_modal' class="modal_dialog hidden block_buttons">
  <p>Round <span id="delete_round_round"></span> for <span id="delete_round_class"></span>
       has no schedule, and no heats have been run.  To choose different racers for this round,
       you need to delete this round and generate a new one.  Is that what you would like to do?</p>
  <form>
    <input type="submit" value="Delete Round"/>
    <input type="button" value="Cancel"
      onclick='close_modal("#delete_round_modal");'/>
  </form>
</div>
</body>
</html>
