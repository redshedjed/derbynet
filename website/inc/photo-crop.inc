<?php
// Cropping photos to the shape set for them in Settings (photo_aspect_ratio).
//
// The original is never changed: the crop is written to the 'cropped' render,
// and the box it was cut from is kept beside it (NAME.crop.json, as fractions
// of the original's width and height) so the Photos page can show it.  A
// photo nobody has cropped gets the largest box of the right shape, centered.

require_once('inc/photo-config.inc');
require_once('inc/action-helpers.inc');

// The box ($x, $y, $w, $h), made wider or taller about its middle to $ratio
// (width / height), and moved back inside a $width x $height picture if it
// runs off an edge.  Only if the picture itself is too narrow (or short) is
// any of the box left out.  The same as crop_to_shape in js/photo-thumbs.js.
function fit_box_to_shape($x, $y, $w, $h, $ratio, $width, $height) {
  if (!($ratio > 0) || $w <= 0 || $h <= 0) {
    return array($x, $y, $w, $h);
  }
  $cx = $x + $w / 2;
  $cy = $y + $h / 2;
  if ($w / $h < $ratio) {
    $w = $h * $ratio;
    if ($w > $width) { $w = $width; $h = $w / $ratio; }
  } else {
    $h = $w / $ratio;
    if ($h > $height) { $h = $height; $w = $h * $ratio; }
  }
  $x = min(max($cx - $w / 2, 0), $width - $w);
  $y = min(max($cy - $h / 2, 0), $height - $h);
  return array($x, $y, $w, $h);
}

function crop_box_path($repo, $basename) {
  return $repo->lookup(RENDER_CROPPED)->file_path(basename($basename)).'.crop.json';
}

// The box the photo was cropped to, as fractions {left, top, right, bottom} of
// the original, or null if it isn't cropped (or was cropped before boxes were
// kept).
function photo_crop_box($repo, $basename) {
  $basename = basename($basename);
  if (!file_exists($repo->lookup(RENDER_CROPPED)->file_path($basename))) {
    return null;
  }
  $json = @file_get_contents(crop_box_path($repo, $basename));
  $box = $json === false ? null : json_decode($json, true);
  return is_array($box) ? $box : null;
}

function forget_crop_box($repo, $basename) {
  @unlink(crop_box_path($repo, $basename));
}

// Crops the original to the box ($x, $y, $w, $h, in the original's pixels),
// fitted to the photo's shape; keeps the box; and points any racer using the
// original at the cropped photo.  Returns false if the picture can't be read.
function crop_photo($repo, $basename, $x, $y, $w, $h) {
  $basename = basename($basename);
  $original = $repo->lookup(RENDER_ORIGINAL);
  $cropped = $repo->lookup(RENDER_CROPPED);
  $source_file_path = $original->file_path($basename);
  list($source_width, $source_height, $image_type) = @getimagesize($source_file_path);
  if (!$source_width || !$source_height) {
    return false;
  }
  $im = open_image($source_file_path, $image_type);
  if ($im === false) {
    return false;
  }

  list($x, $y, $w, $h) = fit_box_to_shape($x, $y, $w, $h, photo_aspect_ratio($repo->name()),
                                          $source_width, $source_height);
  $x = max(0, (int) round($x));
  $y = max(0, (int) round($y));
  $w = max(1, min((int) round($w), $source_width - $x));
  $h = max(1, min((int) round($h), $source_height - $y));

  $crop = imagecreatetruecolor($w, $h);
  imagealphablending($crop, false);
  imagesavealpha($crop, true);
  imagecopy($crop, $im, 0, 0, $x, $y, $w, $h);
  $target_file_path = $cropped->target_file_path($basename);
  write_image($crop, $target_file_path, $image_type);
  imagedestroy($crop);
  imagedestroy($im);

  file_put_contents(crop_box_path($repo, $basename),
                    json_encode(array('left' => $x / $source_width,
                                      'top' => $y / $source_height,
                                      'right' => ($x + $w) / $source_width,
                                      'bottom' => ($y + $h) / $source_height)));
  $cropped->delete_dependents($basename);

  take_action_silently('UPDATE RegistrationInfo'
                       .' SET '.$repo->column_name().' = :photo'
                       .' WHERE '.$repo->column_name().' = :original',
                       array(':photo' => $target_file_path,
                             ':original' => $source_file_path));
  return true;
}

// Gives a photo nobody has cropped the largest centered box of its shape.
// Does nothing if it's already cropped, if no shape is set, or for svg.
function auto_crop_photo($repo, $basename) {
  $basename = basename($basename);
  if (photo_aspect_ratio($repo->name()) <= 0 ||
      file_exists($repo->lookup(RENDER_CROPPED)->file_path($basename))) {
    return;
  }
  $source_file_path = $repo->lookup(RENDER_ORIGINAL)->file_path($basename);
  list($width, $height) = @getimagesize($source_file_path);
  if (!$width || !$height) {
    return;
  }
  if (abs($width / $height - photo_aspect_ratio($repo->name())) < 0.01) {
    // Already the right shape (the camera pages frame their photos): a copy
    // will do, which is quicker than cutting it out again.
    $cropped = $repo->lookup(RENDER_CROPPED);
    if (@copy($source_file_path, $cropped->target_file_path($basename))) {
      file_put_contents(crop_box_path($repo, $basename),
                        json_encode(array('left' => 0, 'top' => 0, 'right' => 1, 'bottom' => 1)));
      $cropped->delete_dependents($basename);
      take_action_silently('UPDATE RegistrationInfo'
                           .' SET '.$repo->column_name().' = :photo'
                           .' WHERE '.$repo->column_name().' = :original',
                           array(':photo' => $cropped->file_path($basename),
                                 ':original' => $source_file_path));
    }
    return;
  }
  crop_photo($repo, $basename, 0, 0, $width, $height);
}
?>
