<?php
// Deleting photos: one at a time (photo.delete) or many (photo.delete-many).

require_once('inc/photo-config.inc');
require_once('inc/photo-crop.inc');

function delete_photo_recursively($dir, $base_name) {
  $dh = @opendir($dir);
  if ($dh === false) {
    return;
  }
  try {
    while (($filename = readdir($dh)) !== false) {
      $fullpath = $dir.DIRECTORY_SEPARATOR.$filename;
      if ($filename == $base_name) {
        @unlink($fullpath);
      } else if ($filename != "." && $filename != ".." && is_dir($fullpath)) {
        delete_photo_recursively($fullpath, $base_name);
      }
    }
  } finally {
    closedir($dh);
  }
}

// The photo files in a repository's directory, as the Photos page lists them
function photo_files($repo) {
  $files = array();
  $dir = $repo->directory();
  $dh = @opendir($dir);
  if ($dh !== false) {
    while (($filename = readdir($dh)) !== false) {
      if (preg_match('/(jpg|jpeg|png|gif|bmp|svg)$/i', $filename)
          && is_file($dir.DIRECTORY_SEPARATOR.$filename)) {
        $files[] = $filename;
      }
    }
    closedir($dh);
  }
  sort($files);
  return $files;
}

// The base names of the photos assigned to racers, as keys
function assigned_photos($repo) {
  global $db;
  $assigned = array();
  try {  // the column may not be defined
    foreach ($db->query('SELECT '.$repo->column_name().' AS photo FROM RegistrationInfo') as $row) {
      if ($row['photo'] !== null && $row['photo'] !== '') {
        $assigned[basename($row['photo'])] = true;
      }
    }
  } catch (Exception $e) {
  }
  return $assigned;
}

// Deletes the photo, and the copies made of it at each size, and takes it off
// any racer it was assigned to.
function delete_photo($repo, $photo) {
  global $db;
  $basename = basename($photo);  // nothing outside the photo directory
  if ($basename == '' || $basename == '.' || $basename == '..') {
    return;
  }
  foreach ($repo->all_renders() as &$render) {
    $photo_path = $render->file_path($basename);
    if (file_exists($photo_path)) {
      @unlink($photo_path);
    }
  }
  delete_photo_recursively($repo->directory(), $basename);
  forget_crop_box($repo, $basename);

  $column = $repo->column_name();
  $racers_to_unassign = array();
  try {  // $column may not be a defined column
    $stmt = $db->prepare('SELECT racerid, '.$column.' AS photo FROM RegistrationInfo'
                       .' WHERE '.$column.' LIKE :imagefile');
    $stmt->execute(array(':imagefile' => '%'.$basename));
    foreach ($stmt as $row) {
      if (basename($row['photo']) == $basename) {
        $racers_to_unassign[] = intval($row['racerid']);
      }
    }
    if (!empty($racers_to_unassign)) {
      $db->exec("UPDATE RegistrationInfo SET $column = ''"
                ." WHERE racerid IN (".implode(',', $racers_to_unassign).")");
    }
  } catch (Exception $e) {
  }
}
?>
