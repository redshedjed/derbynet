<?php

// $_POST['repo'] - Name of the repository ('head' or 'car')
// $_POST['image_name'] - Base filename of the image
// $_POST['left'], top, right, bottom, original_height, original_width - cropping parameters, all in pixels
//
// The box is made wider or taller to the shape set for these photos in
// Settings; see inc/photo-crop.inc.

// Whoever can send photos (Mobile Check-In, a photo stand) can crop and turn them
if (!have_permission(ASSIGN_RACER_IMAGE_PERMISSION | PHOTO_UPLOAD_PERMISSION)) {
  json_not_authorized();
  return true;  // A falsy result would make action.php report "Unrecognized action"
}

require_once('inc/photo-crop.inc');

$image_name = basename($_POST['image_name']);

$photo_repository = photo_repository(isset($_POST['repo']) ? $_POST['repo'] : 'head');

$source_file_path = $photo_repository->lookup(RENDER_ORIGINAL)->file_path($image_name);
list($source_width, $source_height) = @getimagesize($source_file_path);

if (!$source_width || !$source_height ||
    !($_POST['original_width'] > 0) || !($_POST['original_height'] > 0)) {
  json_failure('nosuchfile', "Image $image_name not found.");
  return true;
}

$sx = $source_width / $_POST['original_width'];
$sy = $source_height / $_POST['original_height'];

if (crop_photo($photo_repository, $image_name,
               $_POST['left'] * $sx, $_POST['top'] * $sy,
               ($_POST['right'] - $_POST['left']) * $sx,
               ($_POST['bottom'] - $_POST['top']) * $sy)) {
  json_success();
  json_out('crop', photo_crop_box($photo_repository, $image_name));
} else {
  json_failure('unreadable', "Couldn't read $image_name.");
}

json_out('cache-breaker', time());

?>
