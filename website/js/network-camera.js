'use strict';

// A network (RTSP) track camera, as a replay display sees it: its video comes
// over WebRTC straight from the video hub (see inc/video-hub.inc).  DerbyNet
// just passes along the offer and answer (action video.webrtc).
//
// The same shape as RemoteCamera (viewer-signaling.js), which gets a kiosk's
// camera instead:
//   let cam = new NetworkCamera(viewer_id, stream_cb, camera_name);
//   cam.connected();  cam.close();
// stream_cb gets called with each new stream (after a reconnect, too).
//
// While it has the picture, it checks in for the camera every 2 seconds (as
// a kiosk's camera does for itself), so Settings > Cameras and the Race
// Dashboard can tell it's working.

function NetworkCamera(viewer_id, stream_cb, camera_name) {
  let pc = null;
  let closed = false;
  let retry_timer = 0;
  let checkin_timer = 0;
  let size = '';

  function log(msg) {
    if (typeof logstream == 'function') {
      logstream(camera_name + ' (network): ' + msg);
    } else {
      console.log(camera_name + ' (network): ' + msg);
    }
  }

  // Tries again in a few seconds: the hub or camera may be starting up, or
  // the network may have dropped.
  function lost(why) {
    log(why);
    stop_checkins();
    if (pc) {
      pc.close();
      pc = null;
    }
    if (!closed && !retry_timer) {
      retry_timer = setTimeout(function() {
        retry_timer = 0;
        connect();
      }, 5000);
    }
  }

  function connect() {
    if (closed) {
      return;
    }
    // Race venues often have no internet, so no STUN: the hub and the
    // browser are on the same local network.
    let this_pc = new RTCPeerConnection({iceServers: []});
    pc = this_pc;

    let disconnect_timer = 0;
    this_pc.onconnectionstatechange = function() {
      if (this_pc != pc) {
        return;
      }
      clearTimeout(disconnect_timer);
      if (this_pc.connectionState == 'failed') {
        lost('connection failed');
      } else if (this_pc.connectionState == 'disconnected') {
        // Often recovers on its own
        disconnect_timer = setTimeout(function() {
          if (this_pc == pc && this_pc.connectionState != 'connected') {
            lost('disconnected');
          }
        }, 5000);
      }
    };

    let got_track = false;
    this_pc.ontrack = function(event) {
      if (this_pc != pc || got_track) {
        return;
      }
      got_track = true;
      let stream = new MediaStream();
      stream.addTrack(event.track);
      log('connected');
      stream_cb(stream);
      start_checkins(stream);
    };
    setTimeout(function() {
      if (this_pc == pc && !got_track) {
        lost('no video after 20 seconds');
      }
    }, 20000);

    this_pc.addTransceiver('video', {direction: 'recvonly'});
    this_pc.createOffer()
      .then(function(offer) { return this_pc.setLocalDescription(offer); })
      .then(function() { return ice_gathering_done(this_pc, 2000); })
      .then(function() {
        return $.ajax('action.php',
                      {type: 'POST',
                       data: {action: 'video.webrtc',
                              camera: camera_name,
                              sdp: this_pc.localDescription.sdp}});
      })
      .then(function(data) {
        if (this_pc != pc) {
          return;
        }
        if (!data.answer) {
          throw new Error(data.outcome ? data.outcome.description : 'no answer from the video hub');
        }
        return this_pc.setRemoteDescription({type: 'answer', sdp: data.answer});
      })
      .catch(function(err) {
        if (this_pc == pc) {
          lost((err && err.message) || ('' + err));
        }
      });
  }

  // The hub answers the whole offer at once (no trickle ICE), so the offer
  // should carry this browser's candidates.  Waits at most ms milliseconds.
  function ice_gathering_done(this_pc, ms) {
    if (this_pc.iceGatheringState == 'complete') {
      return Promise.resolve();
    }
    return new Promise(function(resolve) {
      let timer = setTimeout(resolve, ms);
      this_pc.addEventListener('icegatheringstatechange', function() {
        if (this_pc.iceGatheringState == 'complete') {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  }

  function start_checkins(stream) {
    stop_checkins();
    let track = stream.getVideoTracks()[0];
    let check_in = function() {
      // A network camera's track may not know its size until frames arrive
      let s = track ? track.getSettings() : {};
      size = (s.width && s.height) ? s.width + 'x' + s.height + ', ' : '';
      $.ajax('action.php',
             {type: 'POST',
              data: {action: 'replay.poll',
                     client: 'network-' + viewer_id + '-' + camera_name,
                     kind: 'camera',
                     name: camera_name,
                     status: 'network camera, ' + size + 'via the video hub'}});
    };
    check_in();
    checkin_timer = setInterval(check_in, 2000);
  }

  function stop_checkins() {
    clearInterval(checkin_timer);
    checkin_timer = 0;
  }

  this.camera_name = camera_name;
  this.connected = function() { return pc != null && pc.connectionState == 'connected'; };
  this.close = function() {
    closed = true;
    clearTimeout(retry_timer);
    stop_checkins();
    if (pc) {
      pc.close();
      pc = null;
    }
  };

  connect();
}
