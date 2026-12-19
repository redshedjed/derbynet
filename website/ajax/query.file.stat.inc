<?php

// Only for choosing folders in Set-Up and Settings: otherwise anyone could look
// through the server's files
if (!have_permission(SET_UP_PERMISSION)) {
  json_not_authorized();
} else if (!isset($_GET['path'])) {
  json_failure('nopath', "No PATH query argument provided");
} else {
  $path = $_GET['path'];
  json_out('stat', array('file' => $path,
                         'readable' => is_readable($path),
                         'writable' => is_writable($path),
                         'isdir' => is_dir($path)));
}
?>