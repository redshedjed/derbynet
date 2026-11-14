<?php
// Sets up WebRTC video from a network camera, through the video hub: passes
// the browser's SDP offer to the hub and returns the hub's answer.  See
// inc/video-hub.inc and js/network-camera.js.
//
// $_POST['camera']: the track camera's name (Settings > Cameras)
// $_POST['sdp']:    the browser's offer
//
// No login needed: replay displays are kiosks, as for kiosk cameras.

require_once('inc/video-hub.inc');

$camera = isset($_POST['camera']) ? strval($_POST['camera']) : '';
$sdp = isset($_POST['sdp']) ? strval($_POST['sdp']) : '';

// Don't echo the (long) offer back in the response.
json_out('action', array('action' => 'video.webrtc', 'camera' => $camera));

$stream = network_camera_stream($camera);
if ($stream === false) {
  json_failure('not-network', "$camera isn't a network camera (see Settings > Cameras).");
} else if ($sdp == '') {
  json_failure('no-offer', "No SDP offer given.");
} else if (video_hub_url() == '') {
  json_failure('no-hub', "No video hub is set up for network cameras (see Settings > Cameras).");
} else {
  $r = video_hub_request('/api/webrtc?src='.rawurlencode($stream), 20,
                         json_encode(array('type' => 'offer', 'sdp' => $sdp)),
                         'application/json');
  if ($r === false) {
    json_failure('hub-unreachable', "The video hub at ".video_hub_url()." isn't answering.");
  } else if ($r['status'] != 200 && $r['status'] != 201) {
    json_failure('hub-error', "The video hub couldn't get the $camera camera (it said "
                 .$r['status'].": ".substr(trim($r['body']), 0, 200).")");
  } else {
    $answer = json_decode($r['body'], true);
    if (!is_array($answer) || !isset($answer['sdp'])) {
      json_failure('hub-error', "The video hub sent an unexpected answer.");
    } else {
      json_out('answer', $answer['sdp']);
      json_success();
    }
  }
}
?>
