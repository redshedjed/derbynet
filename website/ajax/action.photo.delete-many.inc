<?php
// Deletes many photos at once, as when the wrong ones were uploaded.
// $_POST['repo'] - photo repository name (head or car)
// $_POST['which'] - 'unassigned': the photos not assigned to any racer;
//                   'all': every photo, taking them off the racers too
require_once('inc/photo-delete.inc');

if (have_permission(ASSIGN_RACER_IMAGE_PERMISSION)) {
  $which = isset($_POST['which']) ? $_POST['which'] : '';
  if ($which != 'unassigned' && $which != 'all') {
    json_failure('which', "Say which photos to delete: unassigned or all.");
  } else {
    $repo = photo_repository(isset($_POST['repo']) ? $_POST['repo'] : 'head');
    $assigned = $which == 'unassigned' ? assigned_photos($repo) : array();
    $deleted = 0;
    foreach (photo_files($repo) as $photo) {
      if (!isset($assigned[$photo])) {
        delete_photo($repo, $photo);
        ++$deleted;
      }
    }
    json_out('deleted', $deleted);
    json_success();
  }
} else {
  json_not_authorized();
}

?>
