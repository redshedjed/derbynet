<?php

// Network (RTSP) cameras, served by a "video hub": a go2rtc server
// (https://github.com/AlexxIT/go2rtc) that pulls each camera's stream once
// and re-serves it as WebRTC video to every replay display that wants it.  A
// DerbyNet Raspberry Pi with the "video" role is one (see extras/rpi/00README).
//
// A network camera is a track camera (Settings > Cameras) whose source is a
// camera address rather than a kiosk's camera; see camera_sources() in
// inc/replay.inc.  The hub fetches the list (action.video.hub-sync), so the
// addresses, which may hold camera passwords, only ever go to the hub and to
// the Settings page, never to the displays.
//
// Browsers never talk to the hub's API directly: DerbyNet passes on the WebRTC
// offer and answer (action.video.webrtc), so the hub only has to be reachable
// from this server, there's no cross-origin trouble, and pages served over
// https aren't blocked for mixed content.  The video itself still flows
// straight from the hub to the browser.
//
// The hub's address is the 'video-hub-url' setting, e.g.
//   http://videohub.local/derbynet-video    (a DerbyNet Pi hub)
// A DerbyNet Pi hub fills it in itself, the first time it checks in.

require_once('inc/data.inc');
require_once('inc/replay.inc');

// The hub's base URL, or '' if no hub is configured.  Only http(s) URLs count,
// so the setting can't be used to read files on this server.
function video_hub_url() {
  $url = rtrim(trim(read_raceinfo('video-hub-url', '')), '/');
  if (!preg_match('#^https?://#i', $url)) {
    return '';
  }
  return $url;
}

// Only these kinds of camera address: go2rtc can also run programs ("exec:"
// and the like), which the Settings page mustn't be able to make it do.
// Returns an error message, or '' if $url is fine.
function network_camera_url_problem($url) {
  if ($url === '') {
    return 'No camera address given.';
  }
  if (!preg_match('#^(rtsps?|rtmps?|https?)://\S+$#i', $url)) {
    return 'A camera address starts with rtsp:// (or rtsps, rtmp, http or https),'
        .' and has no spaces.';
  }
  if (strlen($url) > 500) {
    return 'That camera address is too long.';
  }
  return '';
}

// The address with any password replaced by ***, for showing on a page.
function network_camera_url_for_display($url) {
  return preg_replace('#^([a-z0-9+.-]+://[^/@:]*):[^/@]*@#i', '$1:***@', $url);
}

// A go2rtc stream name for a track camera's name: letters, digits, - and _.
function network_camera_stream_base($name) {
  $id = trim(preg_replace('/[^A-Za-z0-9_-]+/', '-', $name), '-');
  return $id === '' ? 'camera' : substr($id, 0, 50);
}

// The track cameras whose source is a network camera, in replay order:
//   [{name, stream, url, enabled}]
// 'stream' is the hub's name for it, unique among them.
function network_cameras() {
  $sources = camera_sources();
  $result = array();
  $taken = array();
  foreach (track_cameras() as $cam) {
    if (!$cam['network']) {
      continue;
    }
    $base = network_camera_stream_base($cam['name']);
    $stream = $base;
    for ($n = 2; isset($taken[strtolower($stream)]); ++$n) {
      $stream = $base.'-'.$n;
    }
    $taken[strtolower($stream)] = true;
    $result[] = array('name' => $cam['name'],
                      'stream' => $stream,
                      'url' => $sources[$cam['name']]['url'],
                      'enabled' => $cam['enabled']);
  }
  return $result;
}

// The hub's stream name for the track camera called $name, or false if it
// isn't a network camera.
function network_camera_stream($name) {
  foreach (network_cameras() as $cam) {
    if ($cam['name'] == $name) {
      return $cam['stream'];
    }
  }
  return false;
}

// Seconds since the hub last fetched the camera list, or -1 if it never has.
function video_hub_last_sync_age() {
  $t = intval(read_raceinfo('video-hub-last-sync', 0));
  return $t > 0 ? max(0, time() - $t) : -1;
}

// Makes one request to the hub.  Returns false if there's no hub or no
// response; otherwise array('status' => int, 'body' => string).
function video_hub_request($path, $timeout, $post_body = null, $content_type = null) {
  $base = video_hub_url();
  if ($base == '') {
    return false;
  }
  $http = array('timeout' => $timeout,
                // Return the body of 4xx/5xx responses rather than failing
                'ignore_errors' => true);
  if ($post_body !== null) {
    $http['method'] = 'POST';
    $http['header'] = "Content-Type: $content_type\r\n";
    $http['content'] = $post_body;
  }
  $body = @file_get_contents($base.$path, false, stream_context_create(array('http' => $http)));
  if ($body === false) {
    return false;
  }
  $headers = function_exists('http_get_last_response_headers')
      ? http_get_last_response_headers() : $http_response_header;
  $status = 0;
  foreach ((array) $headers as $h) {
    // After a redirect there's more than one status line; the last one counts.
    if (preg_match('#^HTTP/\S+\s+(\d+)#', $h, $m)) {
      $status = intval($m[1]);
    }
  }
  return array('status' => $status, 'body' => $body);
}

?>
