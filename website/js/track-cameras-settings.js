'use strict';

// Settings > Cameras: the track cameras (in replay order, each switched on or
// off, with optional tuning of its own), and the replay displays.  Refreshed
// every few seconds, so cameras appear as they connect.  Changes are saved at
// once (action track-camera.edit), not through the settings form.

// The Race Dashboard's replay settings, which "Default" stands for
var g_replay_defaults = {skipback: 4000, showings: 2, rate: 50};

const k_length_choices = [500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000];  // ms
const k_showings_choices = [1, 2, 3];
const k_rate_choices = [10, 25, 50, 75, 100];  // percent

function describe_length(ms) { return (ms / 1000).toFixed(1) + ' s'; }
function describe_showings(n) { return n + (n == 1 ? ' time' : ' times'); }
function describe_rate(pct) { return (pct / 100) + 'x'; }

function describe_age(seconds) {
  if (seconds < 60) {
    return seconds + ' s ago';
  } else if (seconds < 3600) {
    return Math.round(seconds / 60) + ' min ago';
  }
  return 'over an hour ago';
}

// A <select> whose first choice, 0, means "the Race Dashboard's setting"
function tuning_select(field, value, choices, describe, default_value) {
  let select = $("<select/>").attr('data-field', field);
  select.append($("<option/>").val(0).text('Default (' + describe(default_value) + ')'));
  choices.forEach(function(c) {
    select.append($("<option/>").val(c).text(describe(c)));
  });
  if (value && choices.indexOf(value) < 0) {
    // A value set some other way: keep it showing
    select.append($("<option/>").val(value).text(describe(value)));
  }
  select.val(value || 0);
  return select;
}

// Asks for a network camera's address and makes it the camera's source.
function ask_network_camera_url(cam) {
  let url = prompt('The ' + cam.name + " camera's network address (RTSP), e.g.\n"
                   + '  rtsp://user:password@192.168.1.60:554/stream1\n'
                   + "(Set the camera to send H.264: browsers can't show H.265.)",
                   cam.url || 'rtsp://');
  if (url !== null && url.trim() && url.trim() != 'rtsp://' && url.trim() != cam.url) {
    edit_track_camera(cam.name, {op: 'network', url: url.trim()});
  }
}

// Buttons for changing where the camera comes from
function camera_source_buttons(cam) {
  let buttons = $("<span class='camera-source-buttons'/>");
  if (cam.network) {
    buttons.append($("<button type='button' class='btn btn-ghost btn-sm'>Change address</button>")
                   .on('click', function() { ask_network_camera_url(cam); }));
    buttons.append($("<button type='button' class='btn btn-ghost btn-sm'>Use a kiosk's camera</button>")
                   .attr('title', "Stop using the network camera; on the Kiosk Dashboard,"
                         + " make one of a kiosk's cameras the " + cam.name + ' camera')
                   .on('click', function() {
                     if (confirm('Forget the ' + cam.name + " camera's network address?")) {
                       edit_track_camera(cam.name, {op: 'assign', kiosk: ''});
                     }
                   }));
  } else {
    buttons.append($("<button type='button' class='btn btn-ghost btn-sm'>Use a network camera</button>")
                   .attr('title', 'An IP (RTSP) camera, through the video hub, in place of a'
                         + " kiosk's camera")
                   .on('click', function() { ask_network_camera_url(cam); }));
  }
  return buttons;
}

// Where the camera comes from (a kiosk's camera, chosen on the Kiosk
// Dashboard, or a network camera), and how it's doing.  kiosks: {address: name}
function camera_source_cell(cam, client, kiosks) {
  let cell = camera_source_status(cam, client, kiosks);
  cell.append($("<br/>")).append(camera_source_buttons(cam));
  return cell;
}

function camera_source_status(cam, client, kiosks) {
  let cell = $("<td class='camera-status'/>");
  if (cam.network) {
    // Checked in for by the displays that have its picture (network-camera.js)
    let where = 'Network camera ' + cam.url_shown;
    if (client && client.connected) {
      cell.append($("<span class='status-dot on'/>"))
        .append(document.createTextNode(where + ': ' + (client.status || 'connected')));
    } else {
      cell.append($("<span class='status-dot off'/>"))
        .append(document.createTextNode(where + ': no display has its picture'
                                        + (client ? ' (last seen ' + describe_age(client.seconds) + ')'
                                           : '')));
    }
    return cell;
  }
  if (!cam.kiosk) {
    cell.attr('title', "On the Kiosk Dashboard, make one of a kiosk's cameras the "
              + cam.name + ' camera')
      .append($("<span class='status-dot off'/>"))
      .append(document.createTextNode('Not assigned to a kiosk yet'));
    return cell;
  }
  let where = (kiosks[cam.kiosk] || 'a kiosk') + ', ' + cam.device;
  if (client && client.connected) {
    cell.append($("<span class='status-dot on'/>"))
      .append(document.createTextNode(where + ': ' + (client.status || 'connected')));
  } else {
    cell.append($("<span class='status-dot off'/>"))
      .append(document.createTextNode(where + ': not connected'
                                      + (client ? ' (last seen ' + describe_age(client.seconds) + ')' : '')));
  }
  return cell;
}

function render_track_cameras(data) {
  if (!data.cameras) {
    return;
  }
  g_replay_defaults = data.defaults;
  // Don't rebuild the table under someone's hands
  if ($("#track-cameras-table select:focus, #track-cameras-table input:focus").length > 0) {
    return;
  }

  // The most recent check-in for each camera, and for each display, by name
  // (a page opened again elsewhere checks in afresh).
  let camera_clients = {};
  let display_clients = {};
  data.clients.forEach(function(c) {
    if (c.kind != 'camera' && c.kind != 'display') {
      return;  // e.g., a photo stand (the Kiosk Dashboard shows those)
    }
    let by_name = c.kind == 'camera' ? camera_clients : display_clients;
    let prev = by_name[c.name];
    if (!prev || c.last_contact > prev.last_contact) {
      by_name[c.name] = c;
    }
  });
  let displays = Object.keys(display_clients).sort().map(function(n) { return display_clients[n]; });

  let tbody = $("#track-cameras-table tbody").empty();
  data.cameras.forEach(function(cam, i) {
    let row = $("<tr/>").attr('data-name', cam.name);
    row.append($("<td class='camera-order'/>")
               .append($("<button type='button' class='btn btn-secondary btn-sm' title='Earlier'>&#x25B2;</button>")
                       .prop('disabled', i == 0)
                       .on('click', function() { edit_track_camera(cam.name, {op: 'up'}); }))
               .append($("<button type='button' class='btn btn-secondary btn-sm' title='Later'>&#x25BC;</button>")
                       .prop('disabled', i == data.cameras.length - 1)
                       .on('click', function() { edit_track_camera(cam.name, {op: 'down'}); })));
    row.append($("<td class='camera-name'/>")
               .append($("<button type='button' class='btn btn-ghost btn-sm' title='Rename'/>")
                       .text(cam.name)
                       .on('click', function() {
                         let new_name = prompt('New name for the ' + cam.name + ' camera:', cam.name);
                         if (new_name && new_name.trim() && new_name.trim() != cam.name) {
                           edit_track_camera(cam.name, {op: 'rename', new_name: new_name.trim()});
                         }
                       })));
    row.append($("<td/>").append(
      $("<input type='checkbox' class='not-mobile' title='Show this camera in replays'/>")
        .prop('checked', cam.enabled)
        .on('change', function() {
          edit_track_camera(cam.name, {op: 'update', enabled: this.checked ? 1 : 0});
        })));
    row.append($("<td/>").append(tuning_select('skipback', cam.skipback, k_length_choices,
                                               describe_length, g_replay_defaults.skipback)));
    row.append($("<td/>").append(tuning_select('showings', cam.showings, k_showings_choices,
                                               describe_showings, g_replay_defaults.showings)));
    row.append($("<td/>").append(tuning_select('rate', cam.rate, k_rate_choices,
                                               describe_rate, g_replay_defaults.rate)));
    row.append(camera_source_cell(cam, camera_clients[cam.name], data.kiosks || {}));
    row.append($("<td/>").append(
      $("<button type='button' class='btn btn-secondary btn-sm'>Remove</button>")
        .on('click', function() {
          if (confirm('Remove the ' + cam.name + ' camera?')) {
            edit_track_camera(cam.name, {op: 'delete'});
          }
        })));
    row.find('select').on('change', function() {
      let fields = {op: 'update'};
      fields[$(this).attr('data-field')] = $(this).val();
      edit_track_camera(cam.name, fields);
      $(this).trigger('blur');
    });
    tbody.append(row);
    mobile_select(row.find('select'));  // the site's dropdowns (mobile.js)
  });
  $("#no-track-cameras-yet").toggleClass('hidden', data.cameras.length > 0);
  render_video_hub_status(data.hub, data.cameras.some(function(cam) { return cam.network; }));

  let list = $("#replay-displays").empty();
  displays.forEach(function(d) {
    let item = $("<li/>").append($("<span class='status-dot'/>").addClass(d.connected ? 'on' : 'off'))
        .append($("<b/>").text(d.name || 'Replay display'));
    item.append(document.createTextNode(d.connected
                                        ? ': ' + (d.status || 'connected')
                                        : ': not connected (last seen ' + describe_age(d.seconds) + ')'));
    list.append(item);
  });
  if (displays.length == 0) {
    list.append($("<li/>").text('None yet.  In the Kiosk Editor, tick Show replays for the'
                                + " locations whose displays should show them."));
  }
}

// How the video hub (for network cameras) is doing.  hub: {url, last_sync}
function render_video_hub_status(hub, any_network) {
  let status = $("#video-hub-status").empty();
  if (!hub) {
    return;
  }
  // Fill in the hub's address once the hub has set it itself, unless someone
  // is typing in the box
  if (!$("#video-hub-url").is(':focus') && $("#video-hub-url").val() == '' && hub.url) {
    $("#video-hub-url").val(hub.url);
  }
  if (hub.last_sync >= 0 && hub.last_sync < 60) {
    status.append($("<span class='status-dot on'/>"))
      .append(document.createTextNode('The video hub checked in ' + describe_age(hub.last_sync) + '.'));
  } else if (hub.last_sync >= 0) {
    status.append($("<span class='status-dot off'/>"))
      .append(document.createTextNode('The video hub last checked in ' + describe_age(hub.last_sync)
                                      + '; network cameras may not be up to date.'));
  } else if (any_network) {
    status.append($("<span class='status-dot off'/>"))
      .append(document.createTextNode('No video hub has checked in yet.  Network cameras need a'
                                      + ' Raspberry Pi with the "video" role (it can also be the'
                                      + ' server or a kiosk).'));
  }
}

function refresh_track_cameras() {
  $.ajax('action.php',
         {type: 'GET',
          data: {query: 'replay.status'},
          success: render_track_cameras});
}

function edit_track_camera(name, fields) {
  $.ajax('action.php',
         {type: 'POST',
          data: Object.assign({action: 'track-camera.edit', name: name}, fields),
          success: function(data) {
            if (data.outcome && data.outcome.summary != 'success') {
              alert(data.outcome.description);
            }
            refresh_track_cameras();
          }});
}

function on_add_track_camera() {
  let name = $("#new-camera-name").val().trim();
  if (name) {
    $("#new-camera-name").val('');
    edit_track_camera(name, {op: 'add'});
  }
  return false;
}

$(function() {
  if ($("#track-cameras-table").length > 0) {
    refresh_track_cameras();
    setInterval(refresh_track_cameras, 3000);
  }
});
