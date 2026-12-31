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

    $(function() {
      $("#replay-skipback option[value='<?php
         echo read_raceinfo('replay-skipback', '3000'); ?>']").attr('selected', 'selected');
      mobile_select_refresh('#replay-skipback');
      $("#replay-num-showings option[value='<?php
         echo read_raceinfo('replay-num-showings', '2'); ?>']").attr('selected', 'selected');
      mobile_select_refresh('#replay-num-showings');
      $("#replay-rate option[value='<?php
         echo read_raceinfo('replay-rate', '50'); ?>']").attr('selected', 'selected');
      mobile_select_refresh('#replay-rate');
    });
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

<div class="control_column_container">

<div class="control_column">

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

  <div id="supplemental-control-group" class="control_group block_buttons new_round_control hidden">
      <div id="add-new-rounds-button" class="hidden">
          <input type="button" value="Add New Rounds"
                 onclick="show_choose_new_round_modal()"/>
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
      <a class="btn btn-secondary btn-sm" href="#" onclick="open_timer_window(); return false;">Timer</a>
      <a class='btn btn-secondary btn-sm' href='timer-test.php'>Test</a>
      <a class='btn btn-secondary btn-sm' href='timer-test.php#settings'>Settings</a>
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
      <input type="button" class="btn btn-secondary btn-sm" value="Replay Settings" onclick="show_replay_settings_modal();"/>
    </div>
  </div>

</div>

<div class="control_column">

  <div id="playlist-group" class="control_group">
    <h3 class="card-title">Race Plan</h3>
    <p class="section_note">The order the rounds race in.  When a round
      finishes, the Race Plan schedules and starts the next one.</p>
    <div id="race-plan-view"></div>
    <div class="playlist_buttons">
      <?php if (have_permission(SET_UP_PERMISSION)) { /* editing it is set-up */ ?>
      <a class='btn btn-secondary btn-sm' href='playlist.php'>Edit Race Plan</a>
      <?php } ?>
      <div id="playlist-start">
        <input type="button" class="btn btn-success btn-sm" value="Start Race Plan" onclick="handle_start_playlist();"/>
      </div>
    </div>
  </div>

  <div id="master-schedule-group" class="master_schedule_group"></div>

  <!-- One line per round; click a round for its other buttons.  Finished
       rounds fold away under "Finished rounds". -->
  <div id="rounds-list" class="control_group rounds_list">
    <div class="rounds_heading">
      <h3 class="card-title">Rounds</h3>
      <p class="section_note">Every round, whether or not it's in the Race Plan.
        Schedule and race any of them by hand; click a round for more.</p>
    </div>
    <div id="ready-to-race-group" class="scheduling_control_group"></div>
    <div id="not-yet-scheduled-group" class="scheduling_control_group"></div>
    <button type="button" id="done-racing-fold" class="rounds_fold hidden"
            onclick="toggle_finished_rounds()" aria-expanded="false">
      <img src="img/triangle_east.png" alt=""/>Finished rounds (<span data-name="count">0</span>)</button>
    <div id="done-racing-group" class="scheduling_control_group"></div>
  </div>

</div>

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

<div id='replay_settings_modal' class="modal_dialog hidden block_buttons">
  <form>
    <input type="hidden" name="action" value="settings.write"/>
    <h3>Replay Settings</h3>
    <label for="replay-skipback">Duration of replay, in seconds:</label>
    <!-- Value in milliseconds, must match as a string -->
    <select id="replay-skipback" name="replay-skipback">
        <option value="500">0.5</option>
        <option value="1000">1.0</option>
        <option value="1500">1.5</option>
        <option value="2000">2.0</option>
        <option value="2500">2.5</option>
        <option value="3000">3.0</option>
        <option value="3500">3.5</option>
        <option value="4000">4.0</option>
        <option value="4500">4.5</option>
        <option value="5000">5.0</option>
        <!-- <option value="5500">5.5</option> -->
        <option value="6000">6.0</option>
        <!-- <option value="6500">6.5</option> -->
    </select>

    <label for="replay-num-showings">Number of times to show replay:</label>
    <!-- Could be any positive integer -->
    <select id="replay-num-showings" name="replay-num-showings">
        <option value="1">1</option>
        <option value="2">2</option>
        <option value="3">3</option>
    </select>

    <label for="replay_rate">Replay playback speed:</label>
    <!-- Expressed as a percentage -->
    <select id="replay-rate" name="replay-rate">
        <option value="10">0.1x</option>
        <option value="25">0.25x</option>
        <option value="50">0.5x</option>
        <option value="75">0.75x</option>
        <option value="100">1x</option>
    </select>
    <input type="submit" value="Save"/>
    <input type="button" value="Cancel"
      onclick='close_modal("#replay_settings_modal");'/>
  </form>
</div>

<div id='choose_new_round_modal' class="modal_dialog block_buttons hidden">
  <!-- Populated by script: see offer_new_rounds() -->
</div>

<div id='new-round-modal' class="modal_dialog wide_modal block_buttons hidden">
  <form>
    <div id='aggregate-by-div' class='aggregate-only for-choosing-constituents'>
      <label for='aggregate-by-checkbox'>Aggregate by &nbsp;</label>
      <input id='aggregate-by-checkbox' type='checkbox' class='flipswitch'
         onchange='on_aggregate_by_change()'
         data-off-text="<?php echo group_label();?>"
         data-on-text="<?php echo subgroup_label();?>"/>
    </div>

    <div id="new-round-common">
      <div>
        <label for='new-round-top'>Choose top &nbsp;</label>
        <input id='new-round-top' type='number' name="top" value="3" class='not-mobile'/>
        <span id="new-round-top-racers" class='hidden follow-on-only'>&nbsp; racers</span>
      </div>

      <div id='bucketed-div'>
        <label for='bucketed-checkbox'>racers from &nbsp;</label>
        <input id='bucketed-checkbox' type='checkbox' class='flipswitch' name="bucketed"
                 data-group-text="Each <?php echo group_label(); ?>"
                 data-subgroup-text="Each <?php echo subgroup_label(); ?>"
                 data-on-text="Each <?php echo subgroup_label(); ?>"
                 data-off-text="Overall"/>
      </div>
    </div>

    <div id='agg-classname-div' class='aggregate-only'>
      <label for='agg-classname'>Name for new round:</label>
      <input id='agg-classname' type='text' name="classname" value="Grand Finals"/>
    </div>

    <div id='constituent-clip' class='aggregate-only for-choosing-constituents'>
      <div id='constituent-div'>
        <div id='constituent-rounds'></div>
        <div id='constituent-subgroups'></div>
      </div>
    </div>

    <input type="submit" value="Submit"/>
    <input type="button" value="Cancel"
      onclick='g_new_round_modal_open = false; close_modal("#new-round-modal");'/>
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
