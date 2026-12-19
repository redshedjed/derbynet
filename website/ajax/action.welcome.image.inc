<?php
// Uploads the picture for the Welcome kiosk page, and chooses to show it.
//
// $_FILES['upload']
//
// Responds with welcome-image, the picture's URL.

// (Early exits return true: action.php takes a false return as "no such action".)

require_once('inc/welcome.inc');

if (!have_permission(SET_UP_PERMISSION)) {
  json_not_authorized();
  return true;
}

$problem = save_welcome_image(isset($_FILES['upload']) ? $_FILES['upload'] : array());
if ($problem !== false) {
  json_failure($problem[0], $problem[1]);
  return true;
}
write_raceinfo('welcome-kiosk', 'image');
json_out('welcome-image', welcome_image_url());
json_success();
?>
