'use strict';

function on_lane_count_change() {
  var nlanes = $("#n-lanes").val();
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'settings.write',
                 'n-lanes': nlanes}
         });
  var mask = $("#unused-lane-mask").val();
  $("table#lanes tr.lane").remove();
  if (nlanes <= 0) {
    nlanes = 1;
  }
  for (var i = 0; i < nlanes; ++i) {
    var bit = 1 << i;
    $("table#lanes").append(
      $("<tr class='lane' data-lane='" + (i + 1) + "'></tr>")
        .append("<td>" + (i + 1) + "</td>")
        .append($("<td data-bit='" + bit + "'></td>")
                .append($("<img src='img/car-60.png'/>").toggleClass('hidden', (mask & bit) != 0)))
        .append("<td class='time'></td>")
        .append("<td class='place'></td>"));
  }

  // In case the lane count decreased, clear any higher-order bits as they're no
  // longer meaningful
  $("#unused-lane-mask").val(mask & ~(-1 << nlanes));
  
  $("table#lanes td[data-bit]").on('click', on_mask_click);
}

$(function() {
  on_lane_count_change();
  $("#n-lanes").on('keyup mouseup', on_lane_count_change);
});

function on_reverse_lanes_change() {
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'settings.write',
                 'reverse-lanes': $("#reverse-lanes").is(':checked') ? 1 : 0,
                 'reverse-lanes-checkbox': 1}
        });
}
$(function() { $("#reverse-lanes").on('change', on_reverse_lanes_change); });

// "Timer Settings" button clicked: fetch the timer settings from the server and
// then display the modal to change them.
function handle_timer_settings_button() {
  $.ajax('action.php',
         {type: 'GET',
          data: {query: 'timer.settings'},
          success: function(data) {
            open_timer_settings_modal(data);
          }});
}

function open_timer_settings_modal(data) {
  var ports = [];
  if (data.hasOwnProperty('ports')) {
    ports = data.ports.split(',');
  }

  $("#timer_settings_port .mselect").toggleClass('hidden', ports.length == 0);
  if (ports.length != 0) {
    $("#timer_settings_port select").empty();
    $("#timer_settings_port select").append("<option value='' selected='selected'>Auto Port</option>");
    for (var i = 0; i < ports.length; ++i) {
      $("<option/>")
        .attr('value', ports[i])
        .text(ports[i])
        .appendTo($("#timer_settings_port select"));
    }
  }

  var devices = data.devices;
  $("#timer_settings_device .mselect").toggleClass('hidden', devices.length == 0);
  if (devices.length != 0) {
    $("#timer_settings_device select").empty();
    $("#timer_settings_device select").append("<option value='' selected='selected'>Auto Device</option>");
    for (var i = 0; i < devices.length; ++i) {
      $("<option/>")
        .attr('value', devices[i].name)
        .text(devices[i].description)
        .appendTo($("#timer_settings_device select"));
    }
  }
  
  var flags = data.flags;
  g_setting_changes = {};
  $("#timer_settings_modal .setting-status").text("").removeClass("applied waiting problem");
  $("#timer_settings_hint").toggleClass('hidden', flags.length == 0);
  $("#timer_settings_empty").toggleClass('hidden', flags.length != 0);
  var details = data['timer-details'] || {};
  var timer_name = details.human || details.type || '';
  $("#timer_settings_timer").text(timer_name && flags.length ? "For your timer: " + timer_name : "");
  render_timer_settings($("#timer_settings_modal_flags"), flags, timer_name, send_flag_change);

  flipswitch($("#timer_settings_modal").find("input[type='checkbox']"));
  mobile_select_refresh($("#timer_settings_modal select"));

  show_modal("#timer_settings_modal", function(event) {});
}

// This page doesn't require a login, but changing timer settings does.  Without
// this, those changes would silently have no effect for an anonymous user.
$(document).ajaxSuccess(function(event, xhr, settings, data) {
  if (data && data.outcome && data.outcome.code == 'notauthorized') {
    alert("Please log in as the race coordinator to change timer settings.");
  }
});

// Each change in the Timer Settings window is sent as soon as it's made, and a
// note beside it says how far it's got.  The server hands the change to the
// timer, and the timer then reports its settings back; only then does the note
// say "Applied".
//
// Keys are 'flag:<name>', 'port' or 'device'; each value is
// {status:  the element for the note,
//  value:   the new value, as a string,
//  revert:  function to put the control back if the change is refused,
//  sent_at: when the server accepted the change, or 0 until then}
var g_setting_changes = {};
var g_settings_poll_timeout = 0;

var SETTINGS_POLL_MS = 400;
// How long to wait before mentioning that the timer hasn't responded
var SETTINGS_SLOW_MS = 5000;

function send_setting_change(key, status, value, data, revert) {
  var change = {status: status, value: value, revert: revert, sent_at: 0};
  g_setting_changes[key] = change;
  show_setting_status(status, "waiting", "Applying\u2026");

  function refused(text) {
    if (g_setting_changes[key] === change) {  // i.e., not changed again since
      delete g_setting_changes[key];
      change.revert();
      show_setting_status(status, "problem", text);
    }
  }
  $.ajax('action.php',
         {type: 'POST',
          data: data,
          success: function(data) {
            if (data && data.outcome && data.outcome.summary == 'failure') {
              refused("Not changed");
              return;
            }
            change.sent_at = Date.now();
            change.unsaved = data && data.saved === false;
            poll_setting_changes();
          },
          error: function() {
            refused("Not changed: couldn't reach the server");
          }});
}

// While any change is waiting for the timer, keep asking how it's getting on.
function poll_setting_changes() {
  clearTimeout(g_settings_poll_timeout);
  if (Object.keys(g_setting_changes).length == 0 ||
      !g_modal_dialogs.includes("#timer_settings_modal")) {
    return;
  }
  var asked_at = Date.now();
  $.ajax('action.php',
         {type: 'GET',
          data: {query: 'timer.settings'},
          success: function(data) { update_setting_changes(data, asked_at); },
          complete: function() {
            clearTimeout(g_settings_poll_timeout);
            g_settings_poll_timeout = setTimeout(poll_setting_changes, SETTINGS_POLL_MS);
          }});
}

function update_setting_changes(data, asked_at) {
  Object.keys(g_setting_changes).forEach(function(key) {
    var change = g_setting_changes[key];
    if (change.sent_at == 0 || asked_at < change.sent_at) {
      return;  // This answer may be from before the change
    }
    var pending;
    var done;
    if (key == 'port' || key == 'device') {
      // The timer doesn't report which port or device it's using, so being
      // handed over is as much as can be known.
      pending = data[key + '-pending'];
      done = !pending;
    } else {
      var flag = (data.flags || []).find(function(f) { return 'flag:' + f.name == key; });
      pending = flag && flag.hasOwnProperty('pending');
      done = flag && !pending && flag.value == change.value;
    }
    if (done) {
      delete g_setting_changes[key];
      if (change.unsaved) {
        show_setting_status(change.status, "problem", SETTING_UNSAVED);
      } else {
        show_setting_status(change.status, "applied",
                            key.startsWith('flag:') ? "\u2713 Applied" : "\u2713 Sent to timer");
      }
    } else if (Date.now() - change.sent_at > SETTINGS_SLOW_MS) {
      show_setting_status(change.status, "waiting",
                          pending
                          ? "Saved. Waiting for the timer to connect."
                          : "Sent, but the timer hasn't confirmed it.");
    }
  });
}

// For the port and device choices
function on_timer_select_change(key, action) {
  var select = $("#timer_settings_" + key + " select");
  var value = select.val();
  var previous = select.data('previous') || '';
  var data = {action: action};
  data[key] = value;
  select.data('previous', value);
  send_setting_change(key, $("#timer_settings_" + key + " .setting-status"), value, data,
                      function() {
                        select.val(previous).data('previous', previous);
                        mobile_select_refresh(select);
                      });
}
$(function() {
  $("#timer_settings_port select").on('change', function() {
    on_timer_select_change('port', 'timer.assign-port');
  });
  $("#timer_settings_device select").on('change', function() {
    on_timer_select_change('device', 'timer.assign-device');
  });
});

function send_flag_change(input, value, revert) {
  var name = input.attr('data-flag');
  send_setting_change('flag:' + name, setting_status_for(input), value,
                      {action: 'timer.assign-flag',
                       flag: name,
                       value: value},
                      revert);
}

// The Race Dashboard's Settings button links straight to the window.
$(function() {
  if (window.location.hash == '#settings') {
    handle_timer_settings_button();
  }
});

function handle_start_race_button() {
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'timer.remote-start'}
         });
}

function show_mask() {
  var nlanes = $("#n-lanes").val();
  if (nlanes <= 0) {
    nlanes = 1;
  }
  var mask = $("#unused-lane-mask").val();
  for (var i = 0; i < nlanes; ++i) {
    var bit = 1 << i;
    // (mask & bit) is 1 if the lane is unused
    $("table#lanes td[data-bit=" + bit + "] img")
      .toggleClass('hidden', (mask & bit) != 0);
  }
}
$(function() { show_mask(); });

function on_mask_click(event) {
  var mask = $("#unused-lane-mask").val();
  var target = $(event.currentTarget);
  var bit = target.attr('data-bit');

  mask ^= bit;
  target.find('img').toggleClass('hidden', (mask & bit) != 0);

  $("#unused-lane-mask").val(mask);

  $.ajax("action.php",
         {type: 'POST',
          data: {action: 'timer.test',
                 'tt-mask': mask}
         });
}

function on_testing_change(event, synthetic) {
  if (!synthetic) {
    $.ajax('action.php',
           {type: 'POST',
            data: {action: 'timer.test',
                   'test-mode': $("#test-mode").is(':checked') ? 1 : 0,
                  },
           });
  }
}
$(function() { $("#test-mode").on('change', on_testing_change); });

function on_send_log_change(event) {
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'settings.write',
                 'timer-send-logs': $("#timer-send-logs").is(':checked') ? 1 : 0,
                },
         });
}
$(function() { $("#timer-send-logs").on('change', on_send_log_change); });

function is_in_testing_mode(current) {
  if (! current) {
    return false;
  }
  return current.roundid == -100 &&
    current["now_racing"];
}
function update_testing_mode(current) {
  var should_be_checked = is_in_testing_mode(current);
  if ($("#test-mode").is(':checked') != should_be_checked) {
    $("#test-mode").prop('checked', should_be_checked);
    $("#test-mode").trigger('change', /*synthetic*/true);
  }
}

function update_timer_summary(tstate, details, current) {
  $("#timer_status_text").text(tstate.message);
  $("#timer_summary_icon").attr('src', tstate.icon);
  $("#start_race_button_div").toggleClass('hidden',
                                          !is_in_testing_mode(current) ||
                                          !tstate["remote-start"]);
  // Offer the fake timer only if no other timer is connected.
  $("#fake_timer_div").toggleClass('hidden', tstate.state != "1");
}

function update_timer_details(details) {
  $("#timer-details").empty();
  if (details.human) {
    $("<p></p>").text(details.human).appendTo($("#timer-details"));
  } else if (details.type) {
    $("<p></p>").text(details.type).appendTo($("#timer-details"));
  }
  if (details.ident) {
    $("<p></p>").text(details.ident).appendTo($("#timer-details"));
  }
  if (details.options) {
    $("<p></p>").text(details.options).appendTo($("#timer-details"));
  }
}

$(function() {
  var heat_showing = -1;
  var poll_interval = setInterval(function() {
    $.ajax('action.php',
           {type: 'GET',
            data: {query: 'poll.timer.test'},
            success: function(data) {
              if (data["cease"]) {
                clearInterval(poll_interval);
                window.location.href = '../index.php';
                return;
              }
              var tstate = data["timer-state"];
              var current = data["current-heat"];
              var details = data["timer-details"];
              update_timer_summary(tstate, details, current);
              update_timer_details(details);
              if (data.tt.heat != heat_showing) {
                $("table#lanes td.time, table#lanes td.place").text("");
                heat_showing = data.tt.heat;
              }
              update_testing_mode(current);
              $("#unused-lane-mask").val(data.tt.mask);
              show_mask();

              var tt = data.tt.results;
              for (var i = 0; i < tt.length; ++i) {
                var lane = tt[i].lane;
                if (tt[i].hasOwnProperty('time')) {
                  $("table#lanes tr.lane[data-lane=" + lane + "] td.time").text(tt[i].time);
                }
                if (tt[i].hasOwnProperty('place')) {
                  $("table#lanes tr.lane[data-lane=" + lane + "] td.place").text(tt[i].place);
                }
              }
            }
           });
  }, 500);
});


function poll_for_timer_log(seek, timeout) {
  $.ajax('action.php',
         {type: 'GET',
          data: {query: 'timer.log',
                 seek: seek},
          success: function(data) {
            if (data.hasOwnProperty('outcome')) {
              console.log(data);
            }
            if (data.hasOwnProperty('log-file-name')) {
              $("#log-location").text(data['log-file-name']);
            }
            if (data.hasOwnProperty('file-data')) {
              $("#log_text").append(document.createTextNode(data['file-data']));
              $("#log_container").scrollTop($("#log_container").scrollTop()
                                            + $("#log_text")[0].getBoundingClientRect().bottom
                                            - $("#log_container").height());
              timeout = 50;
            } else {
              timeout = 2 * timeout;
              if (timeout > 1000) {
                timeout = 1000;
              }
            }

            if (data.hasOwnProperty('file-size')) {
              seek = data['file-size'];
            } else {
              seek = 0;
            }
            setTimeout(function() { poll_for_timer_log(seek, timeout); }, timeout);
          }
         });
}

function on_resize() {
  $("#log_container").height($(window).height() -
                             $("#log_container")[0].getBoundingClientRect().top - 15);
}

$(function() {
    $("#log-setting-form input").on('change', function(e) {
        $.ajax("action.php",
               {type: 'POST',
                data: $("#log-setting-form").serialize()});
    });

  on_resize();
  $(window).on("resize", on_resize);

  poll_for_timer_log(0, 50);
  });
