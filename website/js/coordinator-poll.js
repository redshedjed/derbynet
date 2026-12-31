// Requires dashboard-ajax.js

// Data structure describing each round:
//
// round = { roundid:
//           class:
//           name:
//           round: (number)
//           roster_size, passed, unscheduled
//           heats_scheduled, heats_run
//           category: one of ("now-racing", "master-schedule",
//                             "ready-to-race", "not-yet-scheduled",
//                             "done-racing",)
//         }
// (racers_scheduled = passed - unscheduled)
// (master-schedule is applied to a synthesized 'totals' round.)
// (now-racing category is applied to the currently-running round.)
//
// A layout sorts the roundids into bins that determine the order in which they
// should be shown.
//
// layout = {'now-racing': []
//           'ready-to-race': [],
//           'not-yet-scheduled': []
//           'done-racing': [],
//          };
//
// g_rounds_layout records the last layout used, to determine whether the page
// really needs updating.

// Page structure is:
//
// div.double_control_column
//   div.scheduling_control_group      #now-racing-group
// div.control_column_container
//   div.control_column
//     div.control_group.heat_control_group
//       (Controls for racing, including #is-current-racing flipswitch.)
//     div.control_group               #supplemental-control-group
//       div                           #add-new-rounds-button
//       div                           #now-racing-group-buttons
//     div.control_group.timer_control_group
//       #timer_status_icon, other stuff
//     div.control_group.queue_control_group
//     div.control_group.replay_control_group
//       #replay_status_icon, replay controls
//   div.control_column
//     div.master_schedule_group       #master-schedule-group
//     div.scheduling_control_group    #ready-to-race-group
//     div.scheduling_control_group    #not-yet-scheduled-group
//     div.scheduling_control_group    #done-racing-group

// g_current_heat_racers remembers who the racers in the current heat
// are, so the modal for manual heat results can be populated when
// displayed.
g_current_heat_racers = new Array();

// The "current" heat as shown to the user.  The timer may cause the server's
// idea of the "current" heat to advance, but, like the now-racing page, we hold
// our "current" heat a few seconds beyond the reporting of results.
g_current_heat = {roundid: 0, heat: 0, hold_until: Date.now() - 1};

// To avoid rewriting (as opposed to updating) round controls constantly,
// keep this signature that gives the roundids in each category, in order.
// We only need to rewrite the round controls when this signature changes.
g_rounds_layout = {'now-racing': ["force a first run"],
                   'plan-rounds': [],
                   'plan-order': [],
                   'ready-to-race': [],
                   'not-yet-scheduled': [],
                   'done-racing': [],
                  };

// Processing a response from coordinator_poll can force the isracing
// flipswitch to change state.  We don't want that change to trigger
// an ajax request to update the database: if we get a little bit out
// of sync with the database, it'll put us into a feedback cycle that
// never ends.
//
// Use this boolean to mark changes induced programmatically, as
// opposed to user input.
g_updating_current_round = false;

// Roundids of an aggregate rounds
g_aggregate_rounds = [];

// Whether the current heat has racers but no times yet (from the timer or by
// hand), and its name: Next Heat asks before leaving such a heat unraced.
var g_current_heat_unraced = false;
var g_current_heat_label = '';
function note_current_heat_results(json) {
  var racers = json.racers || [];
  var current = json['current-heat'] || {};
  g_current_heat_unraced = racers.length > 0 && current.heat > 0 &&
      !racers.some(r => r.finishtime || r.finishplace > 0);
  g_current_heat_label = current.heat > 0
      ? (current.class ? current.class + ', ' : '') + 'Heat ' + current.heat : '';
}

function update_for_last_heat(json) {
  var rerun_type = json['last-heat'];
  var button = $("#rerun-button");
  var enable = true;
  button.attr("data-rerun", rerun_type);
  if (rerun_type == 'recoverable') {
    button.val("Reinstate Heat");
  } else {
    var results = false;
    for (var i = 0; i < json.racers.length; ++i) {
      if (json.racers[i]['finishtime'] || json.racers[i]['finishplace'] > 0) {
        results = true;
      }
    }
    if (results) {
      button.val("Re-Run This Heat");
      button.attr("data-rerun", 'current');
    } else if (rerun_type == 'none') {
      button.val("Re-Run");
      enable = false;
    } else /* rerun_type == 'available' */ {
      button.val("Re-Run Previous");
    }
  }
  button.prop('disabled', !enable);
}


// Last Heat and Next Heat: grayed out when there's no heat to go to.  At the
// end of a finished round in the Race Plan, Next Heat becomes Next Round (in
// green): it starts the plan's next round, as when a round finishes racing.
function update_heat_arrows(json) {
  var current = json['current-heat'];
  var has_prev = true, has_next = true, next_round = false;
  if (current.roundid == -100) {
    // Timer test: as before
  } else if (current.use_master_sched && current.masterheat) {
    has_prev = current.masterheat > 1;
    has_next = current.masterheat < current.max_masterheat;
  } else if (!(current.roundid > 0) || !(current.heat > 0)) {
    has_prev = has_next = false;  // no round selected
  } else {
    has_prev = current.heat > 1;
    has_next = current.heat < current['number-of-heats'];
    if (!has_next) {
      var round = json.rounds.find(r => r.roundid == current.roundid);
      var finished = round && round.heats_scheduled > 0 &&
          round.heats_run >= round.heats_scheduled;
      var plan = (json['race-plan'] || {}).entries || [];
      var in_plan = plan.some(e => e.roundid == current.roundid);
      // A plan round still to race (made yet or not)
      var plan_next = plan.some(e => e.roundid != current.roundid && e.status != 'done');
      next_round = has_next = finished && in_plan && plan_next;
    }
  }
  $("#skip_heat_button").toggleClass('next-round', next_round)
    .attr('title', next_round ? 'This round is done: start the next round in the Race Plan'
                              : 'Move on to the next heat')
    .find('span').text(next_round ? 'Next Round' : 'Next Heat');
  $("#prev_heat_button").toggleClass('disabled', !has_prev)
    .attr('aria-disabled', has_prev ? 'false' : 'true');
  $("#skip_heat_button").toggleClass('disabled', !has_next)
    .attr('aria-disabled', has_next ? 'false' : 'true');
}

// Generate page contents in response to poll.coordinator output

function update_for_current_round(current) {
    var isracing_checkbox = $("#is-currently-racing");
    if (isracing_checkbox.prop('checked') != current['now_racing']) {
        isracing_checkbox.prop('checked', current['now_racing']);
        g_updating_current_round = true;
        try {
            isracing_checkbox.trigger("change", true);
        } finally {
            g_updating_current_round = false;
        }
    }
    update_racing_hint();
}

// What the Racing switch does, in its current position
function update_racing_hint() {
  $("#racing-hint").text($("#is-currently-racing").prop('checked')
                         ? "Results from the timer are recorded, and each heat moves on to the next."
                         : "Paused: results from the timer aren't recorded.  Turn on to race.");
}

function generate_timer_state_group(tstate) {
    $("#timer_status_text").text(tstate.message);
    $("#timer_status_icon").attr('src', tstate.icon);
    if (tstate.lanes != '' && tstate.lanes > 0) {
        $("#lane_count").text(tstate.lanes);
    }
}

function generate_replay_state_group(replay_state) {
  $("#replay_status").text(replay_state.message);
  $("#replay_status_icon").attr('src', replay_state.icon);
  $("#test_replay").toggleClass("hidden", !replay_state.connected);
}

// Updates progress bars with new progress values
function inject_progress_bars(control_group, round) {
    if (round.roster_size > 0) {
        // bar2 (yellow) = passed
        // bar1 (blue) = scheduled
        // Trouble here will be scheduled-but-no-longer-passed, i.e., scheduled > passed
      var passed = round.passed;
        control_group.find(".racers .bar2").width((100 * passed / round.roster_size) + '%');
        if (passed > 0) {
          control_group.find(".racers .bar1").width((100 * (round.passed - round.unscheduled) / passed) + '%');
        }
    }

    if (round.heats_scheduled > 0) {
        control_group.find(".heats .bar1").width((100 * round.heats_run / round.heats_scheduled) + '%');
    }
}

// Injects new progress values into the progress text
function inject_progress_text(control_group, round) {
    control_group.find("[data-name=roster_size]").text(round.roster_size);
    control_group.find("[data-name=n_passed]").text(round.passed);
    control_group.find("[data-name=scheduled]").text(round.passed - round.unscheduled);
    control_group.find("[data-name=n_heats_scheduled]").text(round.heats_scheduled);
    control_group.find("[data-name=n_heats_run]").text(round.heats_run);
}

// Constructs a control group div for this round:
//   div.heat-lineup, only for the current heat
//   div.roundno
//   h3
//   (progress text), collapsible
//   (progress bars)
//   div.collapsible[data-name='buttons']
//
// round = { roundid:
//           class:
//           round: (number)
//           roster_size, passed, racers_scheduled, heats_scheduled, heats_run
//           category: ("master-schedule", "ready-to-race", "not-yet-scheduled", "done-racing")
//         }
// current = { roundid: }
// timer_state = { lanes: }
//





//  div.control_group data-roundid=
//    h3.roundclass
//      img(triangle)
//    div.collapsible
//      p (racers, heats)
//    div.racers.progress
//      div.bar1(no)
//      div.bar2
//    div.block_buttons.collapsible

function generate_scheduling_control_group(round, current, timer_state) {
  var show_checkins = round.round == 1 && round.heats_scheduled == 0;
  
  var control_group = $("<div class=\"control_group scheduling_control\"></div>")
      .attr('data-roundid', round.roundid)
      .appendTo("#" + round.category + "-group")
      .append($("<h3 class=\"roundclass\"></h3>")
              .text(round.name)
              .prepend("<img data-name=\"triangle\" src=\"img/triangle_east.png\"/>"))
      .append($('<div class="collapsible"/>')
              .append('<p>'
                      + (show_checkins
                         ? '<span data-name="roster_size"></span> racer(s), '
                         + '<span data-name="n_passed"></span> passed, ' 
                         + '<span data-name="scheduled"></span> in schedule.'
                         + '<br/>'
                         : '')
                      + '<span data-name="n_heats_scheduled"></span> heats scheduled, '
                      + '<span data-name="n_heats_run"></span> run.'
                      + '</p>'))
      .append('<div class="racers heats progress">'
              + (show_checkins
                 ? "<div class='bar2'>"
                 + "<div class='bar1'></div>"
                 + "</div>"
                 + "</div>"
                 : "")
              + (round.heats_scheduled != 0
                 ? "<div class='bar1'></div>"
                 : "")
              + '</div>')
      // The round's next step (Schedule, Race, Adjust Schedule), on the card
      // without opening it; the rest of its buttons show when it's opened
      .append($("<div data-name=\"actions\" class=\"block_buttons round_actions\"/>"))
      .append($("<div data-name=\"buttons\" class=\"block_buttons collapsible\"/>"));
  // Where the round stands, also without opening it
  control_group.find('h3.roundclass')
    .after('<p class="round_status" data-name="round_status"></p>'
           + '<p class="plan_detail" data-name="plan_detail"></p>');
  // Where it stands, in a word (update_round_lines)
  control_group.find('h3.roundclass').append(' <span class="round_pill" data-name="pill"></span>');

  control_group.find(".collapsible").hide();
  control_group.on('click', function(event) {
    // Pressing one of the round's buttons doesn't open or close it
    if ($(event.target).closest('input, a, .late-arrival-prompt').length > 0) {
      return;
    }
    var closed = control_group.find(".collapsible").css("display") == "none";
    // Don't want the current round to collapse like this...

    $("img[data-name=triangle]").attr('src', 'img/triangle_east.png');
    $(".collapsible").slideUp(200);

    if (closed) {
      control_group.find("img[data-name=triangle]").attr('src', 'img/triangle_south.png');
      control_group.find(".collapsible").slideDown(200); 
    }
  });

  inject_into_scheduling_control_group(round, current, timer_state);
}

// This is the double-wide section describing the current round, at the top of the page
function generate_current_round_control_group(round, current, timer_state) {
  var control_group = $("<div class=\"control_group scheduling_control\"></div>")
      .attr('data-roundid', round.roundid)
      .appendTo("#now-racing-group")
      .append($("<h3 class=\"roundclass\"></h3>")
              .text(round.name))
      .append($("<div class='heat-text'/>")
              .append($('<p>'
                        + '<span data-name="n_heats_scheduled"></span> heats scheduled, '
                        + '<span data-name="n_heats_run"></span> run.'
                        + '</p>'))
              .append('<div class="heat_number"/>'))
    .addClass('current')
    .append("<div class='heat-lineup'></div>")
    // This round's own buttons: Close Round, then the ones from
    // inject_into_scheduling_control_group (Unschedule Heats, Repeat Round, ...)
    .append($("<div class='current_round_actions block_buttons'/>")
            .append('<input type="button" class="close-round-button" value="Close Round"'
                    + ' title="Stop racing this round.  Its results are kept, and'
                    + ' Race picks it up where it left off."'
                    + ' onclick="handle_close_round_button()"/>')
            .append("<div id='now-racing-group-buttons'></div>"));
  control_group.find('h3.roundclass')
    .before("<div class='round_in_progress_tag'>Round in progress</div>");

  inject_into_scheduling_control_group(round, current, timer_state);
}

function reason_for_schedule_change(round) {
  var why = $('<ul/>');
  for (var a = 0; a < round.adjustments.length; ++a) {
    var who = round.adjustments[a];
    var li = $('<li/>').appendTo(why)
        .append($('<span/>').text(who.carnumber))
        .append(' ')
        .append($('<span/>').text(who.firstname + ' ' + who.lastname))
    if (who.why == 'unscheduled') {
      li.append(' isn\'t in the schedule.');
    } else {
      li.append(' is in the schedule but not the racing group.');
    }
  }
  return why;
}

// Injects new values into an existing scheduling control group.  The
// available control buttons get rewritten entirely.
function inject_into_scheduling_control_group(round, current, timer_state) {
  var control_group = $("[data-roundid=" + round.roundid + "]");

  inject_progress_text(control_group, round);
  inject_progress_bars(control_group, round);

  // One line on where the round stands
  var status;
  if (round.heats_scheduled == 0) {
    status = (round.passed || 0) + ' of ' + (round.roster_size || 0) + ' checked in';
  } else if (round.heats_run == round.heats_scheduled) {
    status = 'All ' + round.heats_scheduled + ' heats run';
  } else {
    status = round.heats_run + ' of ' + round.heats_scheduled + ' heats run';
  }
  control_group.find("[data-name=round_status]").text(status);

  // actions: the round's next step, on the card; buttons: the rest, shown
  // when the card is opened.  The current round's all go at the top.
  var buttons = control_group.find("[data-name=buttons]");
  var actions = control_group.find("[data-name=actions]");
  if (round.roundid == current.roundid && round.roundid > 0) {
    buttons = actions = $("#now-racing-group-buttons");
  }
  buttons.empty();
  actions.empty();
  buttons.parent().removeClass('adjustment-needed');

  var lanes_set = timer_state.lanes != '' && timer_state.lanes > 0;
  var quoted_class = String(round['class']).replace(/"/g, '&quot;').replace(/'/g, "\\'");
  if (round.roundid == -1) {
    buttons.append('<input type="button"'
                   + ' onclick="handle_master_next_up()" value="Next Up"/>');
  } else {
    var needs_redo = round.adjustments && round.adjustments.length > 0;
    if (round.heats_scheduled > 0 && round.heats_run == 0) {
      if (needs_redo) {
        // A late arrival: the schedule has to be made again.  Part of running
        // the race, so on the card for everyone.
        actions
          .append($('<div class="late-arrival-prompt"></div>')
                  .append('<p>The race schedule needs to be regenerated because:</p>')
                  .append(reason_for_schedule_change(round))
                  .append('<p>Start by removing the existing race schedule.</p>'))
        .parent().addClass('adjustment-needed');
      }
      if (needs_redo || g_is_admin) {
        (needs_redo ? actions : buttons)
          .append('<input type="button"'
                  + ' onclick="handle_unschedule_button(' + round.roundid
                  + ', \'' + quoted_class + '\', ' + round.round + ')"'
                  + ' value="Unschedule Heats"/>');
      }
    }
    if (needs_redo && round.heats_run > 0) {
      actions
        .append($('<div class="late-arrival-prompt"></div>')
                .append('<p>The race schedule needs to be adjusted because:</p>')
                .append(reason_for_schedule_change(round)))
        .append('<input type="button" class="late-arrival-button"'
                + ' onclick="handle_reschedule_button(this, ' + round.roundid + ')"'
                + ' value="Adjust Schedule"/>')
        .append('<div class="adjustment-in-progress-message hidden">Schedule adjustment in progress</div>')
        .parent().addClass('adjustment-needed');
    }

    var needs_schedule = round.heats_scheduled == 0;
    if (needs_schedule && !lanes_set) {
      actions.append("<p>Can't make heats yet: the number of lanes isn't set"
                     + (g_is_admin ? " (<a href='settings.php#timer-group'>Settings</a>)." : ".")
                     + "</p>");
    } else if (current.use_master_sched) {
      // An interleaved schedule races its rounds together (Next Up)
      if (needs_schedule && round.unscheduled > 0) {
        actions.append('<input type="button"'
                       + ' onclick="handle_schedule_submit(' + round.roundid + ')"'
                       + ' value="Schedule Heats"/>');
      }
    } else if (round.roundid != current.roundid && !needs_redo) {
      // Load Round: brings it up at its next heat without results, or heat 1;
      // makes its heats first if it has none
      var can_load = !needs_schedule || round.unscheduled > 0;
      actions.append($('<input type="button" class="load-round-button" value="Load Round"/>')
                     .attr('onclick', 'handle_load_round_button(' + round.roundid + ', '
                           + (needs_schedule ? 'true' : 'false') + ')')
                     .prop('disabled', !can_load)
                     .attr('title', !can_load ? 'No racers are checked in for this round yet'
                           : needs_schedule ? 'Make its heats and bring it up, with racing off'
                           : round.heats_run >= round.heats_scheduled
                           ? 'Bring it up at heat 1 (it has finished), with racing off'
                           : round.heats_run > 0 ? 'Bring it up at its next heat, with racing off'
                           : 'Bring it up at heat 1, with racing off'));
    }

    if (g_is_admin) {
      if (round.heats_scheduled == 0 && round.heats_run == 0 &&
          (round.round > 1 || round.aggregate)) {
        buttons.append('<input type="button"'
                       + ' onclick="handle_delete_round_button(' + round.roundid
                       + ', \'' + quoted_class + '\', ' + round.round + ')"'
                       + ' value="Delete Round"/>');
      }
      if (round.heats_run > 0) {
        buttons.append('<input type="button"'
                       + ' onclick="handle_purge_button(' + round.roundid + ', ' + round.heats_run + ')"'
                       + ' value="Repeat Round"/>');
      }
    }
  }
}

function generate_current_heat_racers(new_racers, current, nlanes) {
  var racers = g_current_heat_racers;
  // g_current_heat is the heat shown in the current heat field.
  // If that differs from the actual current round, then stick with the g_current_heat for the next
  // several seconds.
  if ((g_current_heat.roundid != current.roundid || g_current_heat.heat != current.heat) &&
      g_current_heat.hold_until == 0 && current.heat_results.length > 0) {
    console.log('Transitioning from ' + g_current_heat.roundid + ':' + g_current_heat.heat
                + ' to ' + current.roundid + ':' + current.heat);
    g_current_heat.hold_until = Date.now() + 10 * 1000;  // 10 seconds
  }

  if (racers.length == 0 && new_racers.length == 0) {
    return;
  }
  var holding = Date.now() < g_current_heat.hold_until;

  $("#now-racing-group .heat_number").empty()
    .append("<h3>Heat " + current.heat + " of "
            + current.heats_scheduled + "</h3>");
  var heat_lineup =
      $("#now-racing-group .heat-lineup").empty()
      .append($("<div class='racing'/>")
              .append(
                "<table>"
                  + "<tr>"
                  + "<th>Lane</th>"
                  + "<th>Car</th>"
                  + "<th>Racer</th>"
                  + "<th>" + (current.use_points ? "Place" : "Time") + "</th>"
                  + "</tr>"
                  + "</table>"));
  if (holding) {
    heat_lineup
      .append("<div class='now-racing-spacer'/>")
      .append($("<div class='staging'/>")
              .append(
                "<table>"
                  + "<tr>"
                  + "<th colspan='2'>Staging</th>"
                  + "</tr>"
                  + "</table>"));
  }
  var racers_table = $("#now-racing-group table").first();
  var next_table = $("#now-racing-group table").slice(1);

  if (!holding) {
    g_current_heat.roundid = current.roundid;
    g_current_heat.heat = current.heat;
    g_current_heat.hold_until = 0;
    g_current_heat_racers = new_racers;
    racers = new_racers;
  }

  for (var lane = 1; lane <= nlanes; ++lane) {
    var r = racers.find(function(rr) { return rr.lane == lane; });
    var hr = false;
    var nr = false;
    if (holding) {
      hr = current.heat_results.find(function(h) { return h.lane == lane; });
      nr = new_racers.find(function(n) { return n.lane == lane; });
    }

    var result = "";
    if (r) {
      result = current.use_points ? r.finishplace : r.finishtime;
    }
    if (holding && hr) {
      result = current.use_points ? hr.place : hr.time;
    }
    racers_table.append('<tr><td>' + lane + '</td>'
                        + '<td>' + (r ? r.carnumber : '') + '</td>'
                        + '<td class="racer-name">' + (r ? r.name : '') + '</td>'
                        + '<td>' + result + '</td>'
                        + '</tr>');
    if (holding) {
      next_table.append('<tr>'
                        + '<td>' + (nr ? nr.carnumber : '&nbsp;') + '</td>'
                        + '<td class="racer-name">' + (nr ? nr.name : '') + '</td>'
                        + '</tr>');
    }
  }
}

// For master scheduling, make a synthetic round data structure by calculating
// totals across all the rounds records for the highest round number.  (I.e., if
// there are round 2 rounds, only total them and exclude the round 1 rounds.)
function calculate_totals(rounds) {
  var max_round = -1;
  for (var i = 0; i < rounds.length; ++i) {
    max_round = Math.max(max_round, rounds[i].round);
  }
  
  var total_roster_size = 0;
  var total_passed = 0;
  var total_racers_scheduled = 0;
  var total_heats_scheduled = 0;
  var total_heats_run = 0;
  for (var i = 0; i < rounds.length; ++i) {
    var round = rounds[i];
    if (round.round == max_round) {
      total_roster_size += round.roster_size;
      total_passed += round.passed;
      total_racers_scheduled += round.passed - round.unscheduled;
      total_heats_scheduled += round.heats_scheduled;
      total_heats_run += round.heats_run;
    }
  }
  return {round: max_round,
          roster_size: total_roster_size,
          passed: total_passed,
          scheduled: total_racers_scheduled,
          heats_scheduled: total_heats_scheduled,
          heats_run: total_heats_run};
}

// The "Next:" line at the top of the dashboard, saying what to do next to
// get the race going: set lanes, schedule a round, race it, turn racing on.
// Hidden while racing.
function update_next_step(json) {
  var current = json['current-heat'];
  var lanes = json['timer-state'] ? json['timer-state'].lanes : 0;
  var rounds = json.rounds || [];
  var to_race = rounds.filter(r => r.heats_scheduled > r.heats_run);
  var to_schedule = rounds.filter(r => r.heats_scheduled == 0 && r.unscheduled > 0);
  var current_has_heats = to_race.some(r => r.roundid == current.roundid);
  var simulate = " (No timer?  <a target='_blank' href='fake-timer.php'>Simulate racing</a> with the Fake Timer.)";
  var next = '';
  if (current.now_racing) {
    next = '';
  } else if (!(lanes > 0)) {
    next = "The number of lanes isn't set: the Administrator sets it on the"
      + " Settings page.  Then rounds can be scheduled.";
  } else if (current_has_heats) {
    next = "Turn <b>Racing</b> on (the switch at the left) to run the heats." + simulate;
  } else if (to_race.length > 0) {
    next = current.use_master_sched
      ? "Press <b>Next Up</b> on the Interleaved Schedule below."
      : "Press <b>Load Round</b> on a round below.";
  } else if (to_schedule.length > 0) {
    next = (current.use_master_sched
            ? "Press <b>Schedule Heats</b> on a round below to make its heats"
            : "Press <b>Load Round</b> on a round below: it makes the round's heats")
      + ($("#playlist-start").is(':visible')
         ? ", or press <b>Start Race Plan</b> to run the rounds in Race Plan order."
         : ".");
  } else if (rounds.some(r => r.heats_run > 0)) {
    next = "All the scheduled heats are done.  The Administrator adds more rounds"
      + " in Edit Race Plan; otherwise, go on to present the awards.";
  } else {
    next = "No racers are checked in yet: check them in on"
      + " <a href='checkin.php'>Race Check-In</a>.";
  }
  $("#not-racing-warning").html(next ? "<b>Next:</b> " + next : '')
    .toggleClass('hidden', next == '');
}

// The banner's Kiosk Scene picker (inc/banner.inc): turning racing on can
// apply the racing scene, so follow the scene the server reports.  Not while
// someone has the picker open or focused.
function update_banner_scene(json) {
  var sel = document.getElementById("banner-scene-select");
  if (!sel || !json.hasOwnProperty("current-scene") || document.activeElement == sel) return;
  var value = json["current-scene"] === "" ? "-1" : String(json["current-scene"]);
  if (sel.value != value) sel.value = value;
}

function process_coordinator_poll_json(json) {
  if (!$("#rounds-note").data('plan-note')) {
    $("#rounds-note").data('plan-note', $("#rounds-note").html());  // (as the page has it)
  }
  if (json['concerns']) {
    // When building a new roster (for a follow-on or aggregate round), there
    // may not be enough racers of a given group or subgroup to populate that
    // piece of the roster fully.  Messages about this come back as "concerns"
    // from the roster.new request.
    for (var concern of json['concerns']) {
      $("<p></p>").text(concern).appendTo("#notifications");
    }
    $("#notifications").removeClass('hidden');
  }

  json['current-heat'].heat_results = [];
  for (var i = 0; i < json['heat-results'].length; ++i) {
    json['current-heat'].heat_results.push(json['heat-results'][i]);
  }
  $("#now-racing-group-buttons").empty();
  update_for_current_round(json['current-heat']);
  update_for_last_heat(json);
  update_banner_scene(json);
  note_current_heat_results(json);
  update_heat_arrows(json);

  $("#start_race_button_div").toggleClass('hidden',
                                          !json['timer-state']['remote-start']);

  g_ready_aggregate_classes = json['ready-aggregate'];

  for (var i = 0; i < json.rounds.length; ++i) {
    // May get changed to now-racing for the current round
    json.rounds[i].category = 
      json.rounds[i].heats_scheduled > json.rounds[i].heats_run
      ? 'ready-to-race'
      : json.rounds[i].heats_run > 0
      ? 'done-racing'
      : 'not-yet-scheduled';
  }

  // The rounds in the Race Plan go in its order, at the top of the list (an
  // interleaved schedule doesn't use the plan)
  var use_master = json['current-heat'].use_master_sched;
  var plan_entries = (!use_master && json['race-plan'] && json['race-plan'].entries) || [];
  var in_plan = {};
  plan_entries.forEach(function(e) { if (e.roundid) in_plan[e.roundid] = true; });
  $.each(json.rounds, function(index, round) {
    if (in_plan[round.roundid]) {
      round.category = 'plan-rounds';
    }
  });
  $("#playlist-group").toggleClass('interleaved', !!use_master);
  $("#rounds-title").text(use_master ? 'Rounds' : 'Race Plan');
  if (use_master) {
    $("#rounds-note").text("The rounds race together, heat by heat, in the Interleaved"
                           + " Schedule: Next Up brings up its next heat.");
  } else if ($("#rounds-note").data('plan-note')) {
    $("#rounds-note").html($("#rounds-note").data('plan-note'));
  }

  if (json['current-heat'].use_master_sched) {
    var totals = calculate_totals(json.rounds);
    totals.roundid = -1;
    totals['class'] = totals.name = "Interleaved Schedule";
    totals.category = "master-schedule";

    if ($("#master-schedule-group .control_group").length == 0) {
      $("#master-schedule-group").empty();
      generate_scheduling_control_group(totals, json['current-heat'], json['timer-state']);
    } else {
      inject_into_scheduling_control_group(totals, json['current-heat'], json['timer-state']);
    }
  } else {
    $("#master-schedule-group").empty();
  }

  var layout = {'now-racing': [],
                'plan-rounds': [],
                // (the plan's order, and which of its rounds is current)
                'plan-order': plan_entries.map(function(e) { return e.queueid + ':' + e.roundid; })
                                .concat(['current:' + json['current-heat'].roundid]),
                'ready-to-race': [],
                'not-yet-scheduled': [],
                'done-racing': [],
               };
  $.each(json.rounds, function (index, round) {
    if (round.roundid == json['current-heat'].roundid) {
      json['current-heat'].heats_scheduled = round.heats_scheduled;
      round.category = 'now-racing';
    }
    layout[round.category].push(round.roundid);
  });

  // matched will be true if the number and order of rounds hasn't
  // changed from what's displayed.
  var matched = true;
  for (var key in layout) {
    if (layout[key].toString() != g_rounds_layout[key].toString()) {
      matched = false;
    }
  }

  if (matched) {
    // TODO Want to remove everything except data-name="buttons"
    $.each(json.rounds, function (index, round) {
      inject_into_scheduling_control_group(round, json['current-heat'], json['timer-state']);
    });
  } else {
    g_rounds_layout = layout;
    $(".scheduling_control_group").empty();
    g_aggregate_rounds = [];
    $.each(json.rounds, function (index, round) {
      if (round.aggregate) {
        g_aggregate_rounds.push(round.roundid);
      }
      if (round.roundid == json['current-heat'].roundid) {
        generate_current_round_control_group(round, json['current-heat'], json['timer-state']);
      } else {
        generate_scheduling_control_group(round, json['current-heat'], json['timer-state']);
      }
    });
    arrange_plan_rows(plan_entries, json['current-heat']);
  }

  generate_timer_state_group(json['timer-state']);

  generate_replay_state_group(json['replay-state']);

  generate_current_heat_racers(json.racers, json['current-heat'], json['timer-state'].lanes);

  if (json['current-heat'].roundid == -100 && json['current-heat'].now_racing) {
    $("#now-racing-group")
      .empty()
      .append($("<h3 id='timer-testing-herald'>Simulated racing in progress</h3>")
              .append("<input class='btn btn-secondary btn-sm stop-test' type='button'"
                      + " onclick='handle_stop_testing();' value='Stop'/>"));
  } else if (json['refused-results'] > 0) {
    $("#now-racing-group")
          .empty()
          .append($("<div id='timer-testing-herald'></div>")
                  .append($("<h3></h3>")
                          .append($("<span></span>").text(json['refused-results']))
                          .append(json['refused-results'] == 1
                                  ? " unexpected result from timer has been received."
                                  : " unexpected results from timer have been received.")));
  } else {
    $('#timer-testing-herald').remove();
  }

  update_next_step(json);

  render_race_plan(json['race-plan']);
  update_round_lines(json);
  $("#other-rounds-heading").toggleClass('hidden', plan_entries.length == 0 ||
      (layout['ready-to-race'].length + layout['not-yet-scheduled'].length) == 0);

  // Finished rounds fold away; the fold shows how many there are
  $("#done-racing-fold").toggleClass('hidden', layout['done-racing'].length == 0)
    .find("[data-name=count]").text(layout['done-racing'].length);

  // Start Race Plan: when no round is selected, or the selected one has
  // finished (e.g. a round outside the plan, raced by hand), and the plan
  // has a round to go to
  var selected = json.rounds.find(r => r.roundid == json['current-heat'].roundid);
  var selected_done = !selected ||
      (selected.heats_scheduled > 0 && selected.heats_run >= selected.heats_scheduled);
  $("#playlist-start").toggleClass('hidden',
                                   !(selected_done &&
                                     !json['current-heat'].now_racing &&
                                     json.rounds.some(r => r['next-round'])));

}

// Opens or closes the "Finished rounds" fold in the Rounds list
function toggle_finished_rounds() {
  var open = !$("#playlist-group").hasClass('show-finished');
  $("#playlist-group").toggleClass('show-finished', open);
  $("#done-racing-fold").attr('aria-expanded', open ? 'true' : 'false')
    .find('img').attr('src', open ? 'img/triangle_south.png' : 'img/triangle_east.png');
}

var g_polling_interval;
var g_poll_pending = false;

function coordinator_poll() {
  if (typeof(phantom_testing) == 'undefined' || !phantom_testing) {
    if (!g_poll_pending) {
      g_poll_pending = true;
      $.ajax(g_action_url,
             {type: 'GET',
              data: {query: 'poll.coordinator',
                     roundid: g_current_heat.roundid,
                     heat: g_current_heat.heat},
              success: function(json) {
                if (json["cease"]) {
                  clearInterval(g_polling_interval);
                  window.location.href = '../index.php';
                  return;
                }
                if (typeof(phantom_testing) == 'undefined' || !phantom_testing) {
                  process_coordinator_poll_json(json);
                }
              },
              complete: function(jqxhr, text_status) {
                // Resume polling, whatever the outcome otherwise.
                g_poll_pending = false;
              },
             });
    }
  } else {
    console.log("NOT polling");
  }
}


$(function() {
  g_polling_interval = setInterval(coordinator_poll, 2000);
  coordinator_poll();
});

// The Race Plan's rows for rounds that aren't a card of their own: the round
// now in progress (its card is at the top of the page) and rounds the plan
// will make when it gets to them.  The plan's rounds are put in its order.
function arrange_plan_rows(entries, current) {
  var group = $("#plan-rounds-group");
  group.children(".plan_only").remove();
  entries.forEach(function(e) {
    var row = e.roundid && e.roundid != current.roundid
        ? group.children(".scheduling_control[data-roundid=" + e.roundid + "]") : $();
    if (row.length == 0) {
      row = $("<div class='control_group scheduling_control plan_only'/>")
        .append($("<h3 class='roundclass'/>").text(e['class'] + ', Round ' + e.round)
                .append(" <span class='round_pill' data-name='pill'></span>"))
        .append("<p class='round_status' data-name='round_status'></p>")
        .append("<p class='plan_detail' data-name='plan_detail'></p>");
      if (e.roundid) {
        row.attr('data-plan-roundid', e.roundid);
      }
    }
    row.attr('data-queueid', e.queueid).appendTo(group);
  });
}

// A round's status, in a word, for its pill: [text, class]
function round_pill(round, current, plan_status) {
  if (round.roundid == current.roundid) {
    return current.now_racing ? ['Racing', 'racing'] : ['Loaded', 'loaded'];
  }
  if (round.heats_scheduled > 0 && round.heats_run >= round.heats_scheduled) return ['Done', 'done'];
  if (round.heats_run > 0) return ['Started', 'paused'];
  if (plan_status == 'next' || round['next-round']) return ['Next', 'next'];
  if (round.heats_scheduled == 0) return ['Not scheduled', 'unscheduled'];
  return ['Scheduled', 'scheduled'];
}

function set_pill(el, pill) {
  el.text(pill[0]).attr('class', 'round_pill pill-' + pill[1]);
}

// Every round line's pill, and the Race Plan's times for each of its rounds
// (render_race_plan, in js/coordinator-race-plan.js)
function update_round_lines(json) {
  var current = json['current-heat'];
  var entries = (!current.use_master_sched && json['race-plan'] && json['race-plan'].entries) || [];
  var plan_by_round = {};
  entries.forEach(function(e) { if (e.roundid) plan_by_round[e.roundid] = e; });
  $.each(json.rounds, function(i, round) {
    var e = plan_by_round[round.roundid];
    set_pill($(".rounds_list .scheduling_control[data-roundid=" + round.roundid + "] [data-name=pill]"),
             round_pill(round, current, e ? e.status : null));
  });
  entries.forEach(function(e) {
    var row = $("#plan-rounds-group [data-queueid=" + e.queueid + "]");
    if (row.hasClass('plan_only')) {
      var is_current = e.roundid && e.roundid == current.roundid;
      set_pill(row.find("[data-name=pill]"),
               is_current ? (current.now_racing ? ['Racing', 'racing'] : ['Loaded', 'loaded'])
                          : e.status == 'done' ? ['Done', 'done'] : ['Planned', 'planned']);
      row.find("[data-name=round_status]").text(
        is_current ? e.heats_run + ' of ' + (e.heats_scheduled || '?') + ' heats run.  It\'s the round in progress, at the top.'
                   : e.roundid ? '' : 'Not made yet: the Race Plan makes it when it gets to it');
    }
    var info = g_race_plan_rows[e.queueid];
    row.find("[data-name=plan_detail]").html(info ? info.detail : '');
  });
}
