<?php

// Adds a version to the addresses of the page's own scripts and stylesheets, e.g.
// js/checkin.js?v=1797722921, so that after an update a browser fetches the new
// ones.  Otherwise it may go on using its old copies for days, and an old script
// with a new page doesn't work.
//
// Works on the finished page, so pages name their files in the ordinary way.
// Included by inc/banner.inc, inc/stylesheet.inc and kiosk.php, which between them
// cover every page.

function add_asset_versions($html) {
  $result = preg_replace_callback(
    '#(<(?:script|link)\b[^>]*\s(?:src|href)=["\'])((?:js|css)/[^"\'?]+\.(?:js|css))(["\'])#',
    function($m) {
      $mtime = @filemtime(dirname(__DIR__).'/'.$m[2]);
      return $m[1].$m[2].($mtime ? '?v='.$mtime : '').$m[3];
    },
    $html);
  return $result === null ? $html : $result;
}

ob_start('add_asset_versions');
?>