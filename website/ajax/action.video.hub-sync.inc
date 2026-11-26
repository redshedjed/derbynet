<?php
// A DerbyNet Pi video hub (the "video" role) calls this every 15 seconds to get
// the network cameras set up in Settings > Cameras.  See inc/video-hub.inc and
// "derbynet-pi video-sync".
//
// $_POST['hub-urls']: the hub's own address(es), best first, separated by
// spaces.  If the 'video-hub-url' setting is empty, it's set to the first of
// these that answers, so a new hub needs no setting up here.
//
// Returns cameras: [{stream, url}], the hub's name for each camera and its
// address.  The addresses may include camera passwords, so this needs a
// login: the hub uses RaceCrew (HUB_USER in derbynet.conf).

require_once('inc/video-hub.inc');

if (!have_permission(PHOTO_UPLOAD_PERMISSION | SET_UP_PERMISSION)) {
  json_not_authorized();
} else {
  if (video_hub_url() == '' && isset($_POST['hub-urls'])) {
    foreach (preg_split('/\s+/', trim(strval($_POST['hub-urls']))) as $candidate) {
      $candidate = rtrim($candidate, '/');
      if (!preg_match('#^https?://[^\s]+$#i', $candidate)) {
        continue;
      }
      // Check that this server can actually reach it (a .local name may not
      // resolve here, for instance).
      write_raceinfo('video-hub-url', $candidate);
      $r = video_hub_request('/cameras.json', 3);
      if ($r !== false && $r['status'] == 200) {
        json_out('hub-url-set', $candidate);
        break;
      }
      write_raceinfo('video-hub-url', '');
    }
  }
  write_raceinfo('video-hub-last-sync', time());

  json_out('cameras', array_map(function($cam) {
                                  return array('stream' => $cam['stream'], 'url' => $cam['url']);
                                }, network_cameras()));
  json_out('hub-url', video_hub_url());
  json_success();
}
?>
