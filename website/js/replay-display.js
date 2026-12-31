'use strict';

// The replay layer over a kiosk (inc/replay-kiosk.inc), for a kiosk whose page
// has Show replays ticked (Kiosk Dashboard, or the scene), or that streams
// track cameras.  It shows the kiosk's page full-screen, records the track all
// the time, and when a heat finishes slides the replay in over the page, then
// back out.  Nothing is set up on the kiosk itself.
//
// What it records: every track camera switched on in Settings > Cameras (a
// kiosk's camera, assigned on the Kiosk Dashboard, or a network camera),
// played one after another in that order, each with any tuning of its own.
//
// Assumes message-poller.js, viewer-signaling.js, network-camera.js,
// track-camera.js and replay-recorder.js.
//
// Commands from the server (see inc/replay.inc):
//   START <heat>                          a heat is staged
//   RACE_STARTS <length> <showings> <%>   the gate opened: replay after
//                                         <length> ms (at least 4 s) unless
//                                         REPLAY comes first
//   REPLAY <length> <showings> <%>        the heat finished: replay now
//   CANCEL                                forget the pending replay
//   TEST <length> <showings> <%>          replay now, to try the settings
//
// States:
//   idle     recording; nothing expected
//   armed    START seen: a heat is staged
//   running  RACE_STARTS seen: replay on REPLAY, or when the timer runs out
//   playing  showing a replay; recording is paused
//
// A replay set off by the RACE_STARTS timer means a later REPLAY for the same
// heat is ignored, until the next START.

var g_replay = {
  state: 'idle',
  // From the latest command: the Race Dashboard's replay settings
  options: {length: 4000, showings: 2, rate: 50},
  timer: 0,               // Pending replay after RACE_STARTS
  replayed_by_timer: false,
  seq: -1,                // Last command seen; -1 until the first poll

  cameras: [],            // Track cameras from the server, in replay order:
                          //   {name, skipback, showings, rate}
  track: {},              // camera name => {remote, recorder, network}
};

function set_replay_state(state, why) {
  console.log('Replay state: ' + g_replay.state + ' -> ' + state + (why ? ' (' + why + ')' : ''));
  g_replay.state = state;
}

function clear_replay_timer() {
  clearTimeout(g_replay.timer);
  g_replay.timer = 0;
}

// The recordings a replay plays, in order, each with its tuning.
function replay_lineup() {
  let o = g_replay.options;
  let lineup = [];
  g_replay.cameras.forEach(function(cam) {
    let entry = g_replay.track[cam.name];
    if (entry && entry.recorder) {
      lineup.push({name: cam.name, recorder: entry.recorder,
                   showings: cam.showings || o.showings, rate: cam.rate || o.rate});
    }
  });
  return lineup;
}

function all_recorders() {
  let recorders = [];
  for (let name in g_replay.track) {
    if (g_replay.track[name].recorder) {
      recorders.push(g_replay.track[name].recorder);
    }
  }
  return recorders;
}

// How much each recorder keeps: its camera's own length, or the setting's.
function length_for_camera(name) {
  let cam = g_replay.cameras.find(function(c) { return c.name == name; });
  return (cam && cam.skipback) || g_replay.options.length;
}

function apply_lengths() {
  for (let name in g_replay.track) {
    if (g_replay.track[name].recorder) {
      g_replay.track[name].recorder.set_length(length_for_camera(name));
    }
  }
}

// words: the command split on spaces, e.g. ['REPLAY', '4000', '2', '50']
function parse_replay_options(words) {
  let length = parseInt(words[1]), showings = parseInt(words[2]), rate = parseInt(words[3]);
  if (length > 0) {
    g_replay.options.length = length;
  }
  if (showings > 0) {
    g_replay.options.showings = showings;
  }
  if (rate > 0) {
    g_replay.options.rate = rate;
  }
  apply_lengths();
}

// The least time after the gate opens before replaying without the timer's
// result (see RACE_STARTS below)
const k_race_fallback_ms = 4000;

function handle_replay_message(cmdline) {
  console.log('* Replay message:', cmdline);
  let words = cmdline.trim().split(/\s+/);
  switch (words[0]) {
  case 'HELLO':
    break;
  case 'START':
    // (The heat's name follows, but isn't needed now that replays aren't saved.)
    g_replay.replayed_by_timer = false;
    if (g_replay.state != 'playing') {
      set_replay_state('armed', 'START');
    }
    break;
  case 'RACE_STARTS':
    parse_replay_options(words);
    if (g_replay.state != 'playing') {
      set_replay_state('running', 'RACE_STARTS');
      clear_replay_timer();
      // In case the timer never reports the finish: replay anyway, once the
      // race is surely over.  That's the replay's length, but never sooner
      // than k_race_fallback_ms, so a short replay (half a second of the
      // finish line) doesn't fire before the cars get there.
      g_replay.timer = setTimeout(function() {
        g_replay.timer = 0;
        g_replay.replayed_by_timer = true;
        trigger_replay('timer after RACE_STARTS');
      }, Math.max(g_replay.options.length, k_race_fallback_ms));
    }
    break;
  case 'REPLAY':
    parse_replay_options(words);
    if (g_replay.replayed_by_timer) {
      console.log('Already replayed this heat (by the timer); ignoring REPLAY');
    } else {
      trigger_replay('REPLAY');
    }
    break;
  case 'CANCEL':
    clear_replay_timer();
    if (g_replay.state != 'playing') {
      set_replay_state('idle', 'CANCEL');
    }
    break;
  case 'TEST':
    parse_replay_options(words);
    trigger_replay('TEST');
    break;
  default:
    console.log('Unrecognized replay message: ' + cmdline);
  }
}

// Freezes the recordings now, and shows them.
function trigger_replay(why) {
  clear_replay_timer();
  if (g_replay.state == 'playing') {
    console.log('Already showing a replay; ignoring ' + why);
    return;
  }
  if (replay_lineup().length == 0) {
    console.log('No camera stream; nothing to replay (' + why + ')');
    set_replay_state('idle', 'no camera');
    return;
  }
  all_recorders().forEach(function(r) { r.stop(); });
  set_replay_state('playing', why);
  show_replay();
}

function show_replay() {
  let lineup = replay_lineup();
  let canvas = document.getElementById("playback");
  canvas.width = $(window).width();
  canvas.height = $(window).height();
  // Name each camera on screen only when there's more than one
  let labeled = lineup.length > 1;

  announce_to_interior('replay-started');
  $("#playback-background").show('slide', function() {
    // One camera after another
    lineup.reduce(function(prev, item) {
      return prev.then(function() {
        return item.recorder.play(canvas, {showings: item.showings, rate: item.rate,
                                           label: labeled ? item.name : ''});
      });
    }, Promise.resolve())
      .then(function() {
        $("#playback-background").hide('slide');
        announce_to_interior('replay-ended');
        set_replay_state('idle', 'replay done');
        // (The cameras may have changed while the replay played.)
        all_recorders().forEach(function(r) { r.start(); });
      });
  });
}

// Posts a message to the page running in the interior iframe.
function announce_to_interior(msg) {
  document.querySelector("#interior").contentWindow.postMessage(msg, '*');
}

// ---------------- Checking in, and listening for commands ----------------

// What this display calls itself on Settings > Cameras: its location's name
var g_display_name = g_replay_kiosk.name;
// kiosk-<address>: what the Kiosk Dashboard knows it by
var g_client_id = 'kiosk-' + g_replay_kiosk.address;

// A command from polling: each is handled once, in order.
function take_command(seq, cmd) {
  if (seq !== undefined) {
    if (seq <= g_replay.seq) {
      return;
    }
    g_replay.seq = seq;
  }
  handle_replay_message(cmd);
}

function display_status() {
  let parts = [g_replay.state];
  g_replay.cameras.forEach(function(cam) {
    let entry = g_replay.track[cam.name];
    // (The display's own webcam has no remote connection to check.)
    let ok = entry && entry.recorder && (!entry.remote || entry.remote.connected());
    parts.push(cam.name + (ok ? ' ok' : ' waiting'));
  });
  if (g_replay.cameras.length == 0) {
    parts.push('no track cameras');
  }
  return parts.join(', ');
}

// Avoid starting another poll request while one is still in flight.
var g_poll_in_flight = false;
var g_last_cameras_json = null;

function poll_once_for_replay() {
  if (g_poll_in_flight) {
    return;
  }
  g_poll_in_flight = true;
  $.ajax("action.php",
         {type: 'POST',
          data: {action: 'replay.poll',
                 client: g_client_id,
                 kind: 'display',
                 name: g_display_name,
                 status: display_status(),
                 since: g_replay.seq},
          success: function(data) {
            if (!data.outcome || data.outcome.summary != 'success') {
              return;
            }
            data.commands.forEach(function(c) { take_command(c.seq, c.cmd); });
            if (data.seq > g_replay.seq) {
              // First poll: start from the latest command, not before.
              g_replay.seq = data.seq;
            }
            let cameras_json = JSON.stringify(data.cameras);
            if (cameras_json != g_last_cameras_json) {
              g_last_cameras_json = cameras_json;
              g_replay.cameras = data.cameras;
              apply_lengths();
              sync_track_cameras();
            }
          },
          complete: function() {
            g_poll_in_flight = false;
          },
         });
}

function listen_for_replay_messages() {
  setInterval(poll_once_for_replay, 250);
  poll_once_for_replay();
}

// ---------------- Track cameras ----------------

// Recording starts once replays are listened for (see below)
var g_replaying = false;

function disconnect_track_camera(name) {
  let entry = g_replay.track[name];
  if (entry.remote) {
    entry.remote.close();
  }
  if (entry.recorder) {
    entry.recorder.close();
  }
  delete g_replay.track[name];
}

// Connects to the track cameras that are switched on, and lets go of any
// that aren't any more.
function sync_track_cameras() {
  if (!g_replaying) {
    return;
  }
  let wanted = g_replay.cameras.map(function(cam) { return cam.name; });
  for (let name in g_replay.track) {
    let cam = g_replay.cameras.find(function(c) { return c.name == name; });
    // (Also starts over with a camera switched between a kiosk's camera and
    // a network camera.)
    if (!cam || !!cam.network != g_replay.track[name].network) {
      disconnect_track_camera(name);
    }
  }
  wanted.forEach(function(name) {
    if (!g_replay.track[name]) {
      connect_track_camera(name);
    }
  });
}

function connect_track_camera(name) {
  let cam = g_replay.cameras.find(function(c) { return c.name == name; });
  let entry = {remote: null, recorder: null, network: !!(cam && cam.network)};
  g_replay.track[name] = entry;
  if (g_own_cameras[name]) {
    // One of this kiosk's own cameras: its picture is right here
    if (g_own_cameras[name].stream()) {
      use_camera_stream(name, g_own_cameras[name].stream());
    }
    return;
  }
  if (entry.network) {
    // A network camera, from the video hub (network-camera.js)
    entry.remote = new NetworkCamera(make_id_string('viewer-'),
                                     function(stream) { use_camera_stream(name, stream); },
                                     name);
    return;
  }
  entry.remote = new RemoteCamera(
    make_id_string('viewer-'),
    {width: $(window).width(), height: $(window).height()},
    function(stream) { use_camera_stream(name, stream); },
    name);
}

// Records a track camera's picture, from now on, for replays.
function use_camera_stream(name, stream) {
  let entry = g_replay.track[name];
  if (!entry) {
    return;
  }
  if (entry.recorder) {
    entry.recorder.close();
  }
  entry.recorder = new ReplayRecorder(stream, {length_ms: length_for_camera(name)});
  // If a replay is showing, recording starts when it's over.
  if (g_replay.state != 'playing') {
    entry.recorder.start();
  }
}

// ---------------- Starting up ----------------

// As a kiosk streaming track cameras: a TrackCameraStation for each, by name
var g_own_cameras = {};

$(function() {
  // The kiosk's own page, beneath
  $("#interior").attr('src', g_replay_kiosk.inner_url);
  // Each of this kiosk's cameras assigned a track camera (Kiosk Dashboard)
  // sends its picture under that name, from whichever page the kiosk shows.
  (g_replay_kiosk.cameras || []).forEach(function(cam, i) {
    let video = $("<video autoplay muted playsinline disablepictureinpicture></video>")
        .appendTo("#own-cameras")[0];
    g_own_cameras[cam.name] = new TrackCameraStation({
      name: cam.name,
      client_id: 'kiosk-' + g_replay_kiosk.address + '-camera-' + (i + 1),
      video: video,
      prefer_label: cam.device,
      on_stream: function(stream) { use_camera_stream(cam.name, stream); },
    });
    g_own_cameras[cam.name].start();
  });
  if (g_replay_kiosk.replays) {
    g_replaying = true;
    sync_track_cameras();
    listen_for_replay_messages();
  }
  console.log('Replay kiosk (re)loaded');
});
