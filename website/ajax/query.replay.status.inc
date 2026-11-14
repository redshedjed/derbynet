<?php
// For Settings > Cameras: the track cameras, and every replay display and
// camera heard from in the last hour.
//
// cameras: [{name, sortorder, enabled, skipback, showings, rate, kiosk, device,
//            network, url}]  (url: a network camera's address, for editing,
//            and url_shown: the same without its password)
// kiosks:  {address: name} for each kiosk a camera comes from
// clients: [{clientid, kind, name, status, last_contact, seconds, connected}]
// defaults: the Race Dashboard's replay settings, for "Default" choices
// hub:     {url, last_sync}: the video hub for network cameras ('' if none),
//          and seconds since it last fetched the cameras (-1: never)

require_once('inc/replay.inc');
require_once('inc/kiosks.inc');
require_once('inc/video-hub.inc');

if (!have_permission(SET_UP_PERMISSION)) {
  json_not_authorized();
} else {
  $cameras = track_cameras();
  $sources = camera_sources();
  $kiosks = array();
  foreach ($cameras as &$cam) {
    if ($cam['kiosk'] !== '') {
      $kiosks[$cam['kiosk']] = kiosk_display_name($cam['kiosk']);
    }
    if ($cam['network']) {
      $cam['url'] = $sources[$cam['name']]['url'];
      $cam['url_shown'] = network_camera_url_for_display($cam['url']);
    }
  }
  unset($cam);
  json_out('cameras', $cameras);
  json_out('kiosks', (object) $kiosks);
  json_out('clients', replay_clients());
  json_out('defaults', array('skipback' => intval(read_raceinfo('replay-skipback', '4000')),
                             'showings' => intval(read_raceinfo('replay-num-showings', '2')),
                             'rate' => intval(read_raceinfo('replay-rate', '50'))));
  json_out('hub', array('url' => video_hub_url(),
                        'last_sync' => video_hub_last_sync_age()));
  json_success();
}
?>
