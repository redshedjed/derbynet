<?php
// What the Welcome kiosk page (kiosks/welcome.kiosk) shows, chosen in
// Settings, Welcome Screen:
//   'pack'   the "Our Pack" text from the About page (inc/about-pack.inc)
//   'image'  a picture, filling the screen
//   'html'   its own text, in RaceInfo 'welcome-html'
// The choice and the text are kept in the database, and the picture in the
// race's imagery folder, so they stay with the race.

require_once('inc/path-info.inc');

function welcome_mode() {
  $mode = read_raceinfo('welcome-kiosk', 'pack');
  return in_array($mode, array('pack', 'image', 'html')) ? $mode : 'pack';
}

// The URL of the welcome picture, or false if there isn't one.  It changes
// when the picture does, so a browser doesn't show an old one.
function welcome_image_url() {
  $path = image_file_path('welcome');
  return $path === false ? false : 'image.php/welcome?v='.filemtime($path);
}

// Saves an uploaded picture ($_FILES entry) as the welcome picture, replacing
// any other.  Returns false if it worked, or else array(code, message).
function save_welcome_image($upload) {
  global $homedir;
  if (!isset($upload['error']) || $upload['error'] != UPLOAD_ERR_OK) {
    return array('upload', isset($upload['error'])
                 && in_array($upload['error'], array(UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE))
                 ? 'That picture is too large to upload.' : 'The upload failed.');
  }
  $info = @getimagesize($upload['tmp_name']);
  $types = array(IMAGETYPE_PNG => 'png', IMAGETYPE_JPEG => 'jpg', IMAGETYPE_GIF => 'gif');
  if ($info === false || !isset($types[$info[2]])) {
    return array('image-type', 'Choose a PNG, JPEG or GIF picture.');
  }

  $dir = empty($homedir) ? data_folder_file_path('imagery')
      : $homedir.DIRECTORY_SEPARATOR.'imagery';
  if (!is_dir($dir) && !@mkdir($dir, 0775, true)) {
    return array('no-folder', 'Can\'t create the folder '.$dir);
  }
  $path = $dir.DIRECTORY_SEPARATOR.'welcome.'.$types[$info[2]];
  if (!@move_uploaded_file($upload['tmp_name'], $path)) {
    return array('cant-write', 'Can\'t save the picture in '.$dir);
  }
  foreach (glob($dir.DIRECTORY_SEPARATOR.'welcome.*') as $old) {
    if ($old != $path) {
      @unlink($old);
    }
  }
  return false;
}
?>
