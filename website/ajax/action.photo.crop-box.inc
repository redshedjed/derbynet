<?php
// $_POST['repo'] - 'head' or 'car'
// $_POST['image_name'] - base name of the photo
//
// For the crop window on the Photos page: where the photo is cropped, as
// fractions {left, top, right, bottom} of the original, or null if not known.
// A photo nobody has cropped is cropped to its shape first (see
// inc/photo-crop.inc), so photos from before that get fixed when opened.

// Whoever can send photos (Mobile Check-In, a photo stand) can crop and turn them
if (!have_permission(ASSIGN_RACER_IMAGE_PERMISSION | PHOTO_UPLOAD_PERMISSION)) {
  json_not_authorized();
  return true;
}

require_once('inc/photo-crop.inc');

$repo = photo_repository(isset($_POST['repo']) ? $_POST['repo'] : 'head');
$image_name = basename($_POST['image_name'] ?? '');
$was_cropped = file_exists($repo->lookup(RENDER_CROPPED)->file_path($image_name));

auto_crop_photo($repo, $image_name);

json_out('crop', photo_crop_box($repo, $image_name));
if (!$was_cropped && file_exists($repo->lookup(RENDER_CROPPED)->file_path($image_name))) {
  json_out('cache-breaker', time());
}
json_success();
?>
