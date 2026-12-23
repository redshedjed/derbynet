<?php
// $_POST['repo'] - photo repository name
// $_POST['photo'] - base name of photo file
require_once('inc/photo-delete.inc');
require_once('inc/events.inc');

if (have_permission(ASSIGN_RACER_IMAGE_PERMISSION)) {
  delete_photo(photo_repository(isset($_POST['repo']) ? $_POST['repo'] : 'head'), $_POST['photo']);
  json_success();
} else {
  json_not_authorized();
}

?>
