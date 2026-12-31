// Requires dashboard-ajax.js

// g_current_heat_racers remembers who the racers in the current heat
// are, so the modal for manual heat results can be populated when
// displayed.
g_current_heat_racers = new Array();

// Processing a response from coordinator_poll can force the isracing
// flipswitch to change state.  We don't want that change to trigger
// an ajax request to update the database: if we get a little bit out
// of sync with the database, it'll put us into a feedback cycle that
// never ends.
//
// Use this boolean to mark changes induced programmatically, as
// opposed to user input.
g_updating_current_round = false;

// Controls for current racing group:

function handle_start_race_button() {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'timer.remote-start'}
         });
}

function handle_isracing_change(event, scripted) {
    if (!g_updating_current_round) {
        $.ajax(g_action_url,
               {type: 'POST',
                data: {action: 'heat.select',
                       now_racing: $("#is-currently-racing").prop('checked') ? 1 : 0},
                success: function(json) { process_coordinator_poll_json(json); }
               });
    }
}
$(function() {
  $("#is-currently-racing").on("change", handle_isracing_change)
    .on("change", function() { update_racing_hint(); });
  update_racing_hint();
});

// Close Round: no round is current any more; its results are kept, and its
// Race button picks it up at its first heat without results.
function handle_close_round_button() {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'heat.select',
                   roundid: -1,
                   now_racing: 0},
            success: function(json) { process_coordinator_poll_json(json); }
           });
}

function handle_skip_heat_button() {
    if ($("#skip_heat_button").hasClass('disabled')) return;  // no heat after this one
    // Moving on from a heat with no times leaves it unraced: say so first,
    // and offer to enter its times by hand.  (Next Round only shows once the
    // round's heats are all run.)
    if (!$("#skip_heat_button").hasClass('next-round') && g_current_heat_unraced) {
      $("#skip_unraced_heat").text(g_current_heat_label || 'This heat');
      show_modal("#skip_unraced_modal", function(event) {
        close_modal("#skip_unraced_modal");
        skip_to_next_heat();
        return false;
      });
      return;
    }
    skip_to_next_heat();
}

function skip_to_next_heat() {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'heat.select',
                   heat: 'next'},
            success: function(json) { process_coordinator_poll_json(json); }
           });
}

function handle_previous_heat_button() {
    if ($("#prev_heat_button").hasClass('disabled')) return;  // no heat before this one
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'heat.select',
                   heat: 'prev'},
            success: function(json) { process_coordinator_poll_json(json); }
           });
}

function handle_rerun(button) {
  var rerun_type = $(button).attr('data-rerun');
  // rerun_type values are: 'none', recoverable, available, current
  if (rerun_type == 'current' || rerun_type == 'available') {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'heat.rerun',
                   heat: rerun_type == 'current' ? 'current' : 'last'},
            success: function(data) { process_coordinator_poll_json(data); }
           });
  } else if (rerun_type = 'recoverable') {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'heat.reinstate'},
            success: function(data) { process_coordinator_poll_json(data); }
           });
  }
}

// Controls for Replay
function handle_test_replay() {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'replay.test'}
           });
}

function trigger_replay() {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'replay.trigger'}
         });
}

// Present the modal for entering manual heat results.
//
// If should_trigger_replay is true, and there aren't any existing results for
// this heat, then trigger a replay event as we're present the manual results
// modal.
function on_manual_results_button_click(should_trigger_replay) {
    // g_current_heat_racers: lane, name, carnumber, finishtime, finishplace
    var racer_table = $("#manual_results_modal table");
    racer_table.empty();
  // TODO Show place instead of time if using points
    racer_table.append("<tr><th>Lane</th><th>Racer</th><th>Car</th><th>Time</th></tr>");
    var any_results = false;
    for (var i = 0; i < g_current_heat_racers.length; ++i) {
        var racer = g_current_heat_racers[i];
        racer_table.append("<tr><td>" + racer.lane + "</td>"
                           + "<td>" + racer.name + "</td>"
                           + "<td>" + racer.carnumber + "</td>"
                           + "<td><input class='lane-time' type='number' step='0.00001'"
                               + " name='lane" + racer.lane + "'" 
                               + " value='" + racer.finishtime + "'/>"
                           + "</td>"
                           + "</tr>");
        if (racer.finishtime) {
            any_results = true;
        }
    }

    if (any_results) {
      $("#discard-results").removeClass("hidden");
    } else {
      if (should_trigger_replay) {
        trigger_replay();
      }
      $("#discard-results").addClass("hidden");
    }

    show_modal("#manual_results_modal", function(event) {
        handle_manual_results_submit();
        return false;
    });
}

function handle_manual_results_submit( ) {
    close_modal("#manual_results_modal");
    $.ajax(g_action_url,
           {type: 'POST',
            data: $("#manual_results_modal form").serialize(),
            success: function(data) { process_coordinator_poll_json(data); }
           });
}

function handle_discard_results_button() {
    close_modal("#manual_results_modal");
    $.ajax(g_action_url,
           {type: 'POST',
            // TODO: There's a risk that the coordinator form gets
            // grossly out of sync with the database, such that the
            // identification of 'current' heat is different from what
            // the user chose.  If current-heat changes while
            // manual-results dialog is open, maybe close the dialog
            // and start over?
            data: {action: 'result.delete',
                   roundid: 'current',
                   heat: 'current'},
            success: function(data) { process_coordinator_poll_json(data); }
           });
}

// Controls for racing rounds

// Schedule (on a round's card): makes the round's heats right away.  How many
// times each racer runs in each lane comes from Settings (Racing and
// Scoring), unless n_times_per_lane is given.  then_race: and make it the
// round being raced.
// Schedule Heats (an interleaved schedule's rounds)
function handle_schedule_submit(roundid, n_times_per_lane) {
    var data = {action: 'schedule.generate',
                roundid: roundid};
    if (n_times_per_lane) {
      data.n_times_per_lane = n_times_per_lane;
    }
    $.ajax(g_action_url,
           {type: 'POST',
            data: data,
            success: function(data) {
              if (data.outcome.summary != 'success') {
                alert("Unsuccessful scheduling: " + data.outcome.description);
              }
              process_coordinator_poll_json(data);
            }
           });
}

function handle_reschedule_button(button, roundid) {
  g_poll_pending = true;  // Stop polling while we're adjusting
  $(button).prop('disabled', true)
    .parent().find('.adjustment-in-progress-message').removeClass('hidden');
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'schedule.reschedule',
                 roundid: roundid},
          success: function(json) {
            $(button).prop('disabled', false);
            process_coordinator_poll_json(json);
          },
          complete: function(jqxhr, text_status) {
            // Resume polling, whatever the outcome.
            g_poll_pending = false;
          },
         });
}

// Load Round: makes the round the current one, with racing off (the Racing
// switch turns it on).  The server picks the heat: the first one without
// results, or heat 1 if they all have results.  A round without heats yet
// gets them first.
function handle_load_round_button(roundid, needs_schedule) {
  var load = function() {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'heat.select',
                   roundid: roundid,
                   now_racing: 0},
            success: function(json) { process_coordinator_poll_json(json); }
           });
  };
  if (!needs_schedule) {
    load();
    return;
  }
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'schedule.generate', roundid: roundid},
          success: function(data) {
            if (data.outcome.summary != 'success') {
              alert("Couldn't make this round's heats: " + data.outcome.description);
              process_coordinator_poll_json(data);
              return;
            }
            load();
          }
         });
}

function handle_unschedule_button(roundid, classname, round) {
    $("#unschedule_round").text(round);
    $("#unschedule_class").text(classname);
    show_modal("#unschedule_modal", function(event) {
        close_modal("#unschedule_modal");
        $.ajax(g_action_url,
               {type: 'POST',
                data: {action: 'schedule.unschedule',
                       roundid: roundid},
                success: function(data) { process_coordinator_poll_json(data); }
               });
        return false;
    });
}

function handle_delete_round_button(roundid, classname, round) {
    $("#delete_round_round").text(round);
    $("#delete_round_class").text(classname);
    show_modal("#delete_round_modal", function(event) {
        close_modal("#delete_round_modal");
        $.ajax(g_action_url,
               {type: 'POST',
                data: {action: 'roster.delete',
                       roundid: roundid},
                success: function(data) { process_coordinator_poll_json(data); }
               });
        return false;
    });
}

function handle_purge_button(roundid, heats_run) {
  var control_group = $("div[data-roundid=\"" + roundid + "\"]");
  $("#purge_round_name").text(control_group.find(".roundclass").text());
  $("#purge_round_no").text(control_group.find(".roundno").text());
  $("#purge_results_count").text(heats_run);
  show_modal("#purge_modal", function(event) {
    close_modal("#purge_modal");
    show_secondary_modal("#purge_confirmation_modal", function(event) {
      close_secondary_modal("#purge_confirmation_modal");
      $.ajax('action.php',
           {type: 'POST',
            data: {action: 'database.purge',
                   purge: 'results',
                   roundid: roundid},
            success: function(data) { coordinator_poll(); }
           });
      return false;
    });
    return false;
  });
}

function handle_master_next_up() {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'heat.select',
                   heat: 'next-up',
                   now_racing: 0},
            success: function(json) { process_coordinator_poll_json(json); }
           });
}

function handle_stop_testing() {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'timer.test',
                 'test-mode': 0},
         });
}

function handle_start_playlist() {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'playlist.start'}
         });
}

function clear_notifications() {
  $("#notifications p").remove();
  $("#notifications").addClass('hidden');
  return false;
}
