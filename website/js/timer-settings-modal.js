// The Timer Settings window: the timer's own settings (port, model, and the
// settings its model has), as the timer reports them.  Each change is sent to
// the timer at once.  Used by the Timer Testing page and the Settings page
// (inc/timer-settings-modal.inc has the window; js/timer-settings.js draws the
// settings).  Changing them takes the Administrator.
'use strict';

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

// Changing the timer's settings takes the Administrator.  Without this, a
// change by anyone else would silently have no effect.
$(document).ajaxSuccess(function(event, xhr, settings, data) {
  if (data && data.outcome && data.outcome.code == 'notauthorized' &&
      /action=timer\.assign/.test(settings.data || '')) {
    alert("Please log in as the Administrator to change timer settings.");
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
