<?php
// The replay display used to be set up here, on the display itself (its
// camera, the page beneath, a delay).  Replays are now a setting of a kiosk's
// page, ticked on the Kiosk Dashboard or in a scene, with the track cameras in
// Settings > Cameras, so a display needs nothing set up on it: one opened here
// is simply a kiosk.
$query = isset($_GET['address']) ? '?'.http_build_query(array('address' => $_GET['address'])) : '';
header('Location: kiosk.php'.$query);
?>
