<?php session_start();
require_once('inc/data.inc');
require_once('inc/authorize.inc');
session_write_close();
require_once('inc/banner.inc');
require_once('inc/car-numbering.inc');
require_once('inc/partitions.inc');
require_once('inc/photo-config.inc');
require_once('inc/locked.inc');
require_once('inc/default-database-directory.inc');
require_once('inc/name-mangler.inc');
require_once('inc/photos-on-now-racing.inc');
require_once('inc/pick_image_set.inc');
require_once('inc/xbs.inc');
require_once('inc/about-pack.inc');
require_once('inc/welcome.inc');

require_permission(SET_UP_PERMISSION);

$schedules_exist = read_single_value('SELECT COUNT(*) FROM RaceChart'
                                     .' WHERE COALESCE(completed, \'\') = \'\'');
?><!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/>
<title>Pinewood Derby Race Settings</title>
<?php require('inc/stylesheet.inc'); ?>
<link rel="stylesheet" type="text/css" href="css/mobile.css"/>
<link rel="stylesheet" type="text/css" href="css/chooser.css"/>
<link rel="stylesheet" type="text/css" href="css/settings.css"/>
<link rel="stylesheet" type="text/css" href="css/timer-settings.css"/>
<script type="text/javascript" src="js/jquery.js"></script>
<script type="text/javascript" src="js/jquery-migrate.js"></script>
<script type="text/javascript" src="js/ajax-setup.js"></script>
<script type="text/javascript" src="js/mobile.js"></script>
<script type="text/javascript" src="js/modal.js"></script>
<script type="text/javascript" src="js/dashboard-ajax.js"></script>
<script type="text/javascript" src="js/chooser.js"></script>
<script type="text/javascript" src="js/settings.js"></script>
<script type="text/javascript" src="js/track-cameras-settings.js"></script>
<script type="text/javascript" src="js/timer-alive.js"></script>
<script type="text/javascript" src="js/timer-settings.js"></script>
<script type="text/javascript" src="js/timer-settings-modal.js"></script>
<script type="text/javascript">
// Returns a string identifying the directory at which browsing for photo
// directories should start.  See js/settings.js' browse_for_photo_directory().
function photo_directory_base() {
  <?php
  if (isset($db_connection_string) && substr($db_connection_string, 0, 7) == 'sqlite:') {
    echo 'return '.json_encode(substr($db_connection_string, 7)).';';
  } else {
    $default_path = default_database_directory();
    if (!empty($default_path)) {
      echo 'return '.json_encode($default_path.DIRECTORY_SEPARATOR).';';
    } else {
      echo 'return "";';
    }
  }
  ?>
}
</script>
</head>
<body>
<?php
make_banner('Settings', 'setup.php');

$use_subgroups = use_subgroups();
$use_xbs = read_raceinfo_boolean('use-xbs');
$xbs_award = xbs_award();
$use_master_sched = read_raceinfo_boolean('use-master-sched');

$photos_on_now_racing = read_photos_on_now_racing();
$show_car_photos_on_deck = read_raceinfo_boolean('show-cars-on-deck');
$show_racer_photos_rr = read_raceinfo_boolean('show-racer-photos-rr');
$show_car_photos_rr = read_raceinfo_boolean('show-car-photos-rr');
$locked_settings = locked_settings();
$name_style = read_name_style();
$finish_formatting = get_finishtime_formatting_string();
if (read_raceinfo('drop-slowest') && read_raceinfo('scoring', -1) == -1) {
  write_raceinfo('scoring', 1);
}
$scoring = read_raceinfo('scoring', 0);

list($car_numbering_mult, $car_numbering_smallest) = read_car_numbering_values();

if (read_raceinfo('max-runs-per-car', 0) != 0) {
  $schedule_method = 'abbreviated';
} else if (read_raceinfo_boolean('rotation-schedule')) {
  $schedule_method = 'rotation';
} else {
  $schedule_method = 'normal';
}
?>

<div class="page-content settings_page">
<form id="settings_form">
  <!-- Everything about the timer is here; the Race Dashboard's and Timer
       Testing's Settings links come to it -->
  <section class="settings_group card card-accent accent-during" id="timer-group">
    <h2 class="card-title">Track and Timer</h2>
    <div class="settings_group_settings">
      <p class="timer-buttons">
        <a class="btn btn-secondary btn-sm" href="#" onclick="open_timer_window(); return false;"
           title="The window that talks to the timer (keep it open while racing)">Timer Window</a>
        <input type="button" class="btn btn-secondary btn-sm" value="Timer Settings"
           title="The timer's own settings: port, model, gate and the like"
           onclick="handle_timer_settings_button();"/>
        <a class="btn btn-secondary btn-sm" href="timer-test.php">Test the Timer</a>
        <a class="btn btn-secondary btn-sm" href="fake-timer.php" target="_blank"
           title="Race without a timer: a page that acts as the timer (keep its tab open)">Fake Timer</a>
      </p>
      <p>
        <input id="warn-no-timer" name="warn-no-timer" class="not-mobile"
                type="checkbox"<?php if (warn_no_timer()) echo ' checked="checked"';?>/>
        <label title="Enable this if you plan to enter times manually or use with GPRM. It will remove the warning from the 'now racing' dashboard regarding the timer not being connected.">
               Warn when timer not connected</label>
      </p>
      <div class="track-settings<?php if ($schedules_exist) echo ' schedules-exist'; ?>">
        <p class="warning<?php if (!$schedules_exist) echo ' hidden'; ?>">Racing schedules
           already exist, so the lanes can't be changed.  Remove unraced schedules first.</p>
        <p>
          <input id="n-lanes" name="n-lanes" type="number" min="0" max="20"
                 class="not-mobile" <?php if ($schedules_exist) echo 'disabled="disabled"'; ?>
                 value="<?php echo get_lane_count(); ?>"/>
          <label for="n-lanes">Number of lanes on the track.</label>
        </p>
        <p>
          <input type="hidden" id="unused-lane-mask" name="unused-lane-mask"
                <?php if ($schedules_exist) echo 'disabled="disabled"'; ?>
                value="<?php echo read_raceinfo('unused-lane-mask', 0); ?>"/>
          Lanes available for scheduling:</p>
        <p>
          <span id="lanes-in-use"></span>
        </p>
        <p class="settings-hint">Click a lane to take it out of use (a damaged
          lane, say): heats won't put racers in it, and the timer ignores it.</p>
      </div>
      <p>
        <input id="reverse-lanes" name="reverse-lanes" class="not-mobile"
               type="checkbox"<?php if (read_raceinfo_boolean('reverse-lanes')) echo ' checked="checked"';?>/>
        <label for="reverse-lanes">Number lanes in reverse</label>
      </p>
      <p class="settings-hint">Only for the timer: tick this if it reports lane 1's
        time for the lane marked 4 on the track (check with a test heat on the
        Timer page).  The screens always use the track's lane numbers.</p>
      <p>
        <a href="#" class="small-button"
             onclick="on_set_lane_colors_click(); return false;">Set Lane Colors</a>
        <input type="hidden" id="lane-colors" name="lane-colors"
           value="<?php echo read_raceinfo('lane-colors', ''); ?>"/>
      </p>
      <p class="settings-hint">The color of each lane on the Race Schedule and Now
        Racing screens, to match the track.</p>
      <p>
        <input id="track-length" name="track-length" type="number" min="0" max="999"
               class="not-mobile"
               value="<?php echo read_raceinfo('track-length', 40); ?>"/>
        <label for="track-length">Track length (in feet)</label>
      </p>
      <p>Displayed time precision:
        <input type="radio" name="finish-formatting" value="%5.3f" id="finish-formatting-3"
          class="not-mobile"<?php
        echo $finish_formatting == "%5.3f" ? ' checked="checked"' : '';
        ?>/><label for="finish-formatting-3">4 digits (0.001)</label>&nbsp;
        <input type="radio" name="finish-formatting" value="%6.4f" id="finish-formatting-4"
          class="not-mobile"<?php
        echo $finish_formatting == "%6.4f" ? ' checked="checked"' : '';
        ?>/><label for="finish-formatting-4">5 digits (0.0001)</label>
      </p>
      <p>
      <label for="now-racing-linger-sec">Previous heat linger time (sec.) for "Now Racing"</label>
         <input type="hidden" id="now-racing-linger-ms" name="now-racing-linger-ms"
           value="<?php echo read_raceinfo('now-racing-linger-ms', 10000); ?>"/>
         <input type="number" id="now-racing-linger-sec" name="now-racing-linger-sec"
                value="<?php echo sprintf("%0.1f", read_raceinfo('now-racing-linger-ms', 10000) / 1000); ?>"
           step="0.1" class="do-not-post not-mobile"/>
      </p>
    </div>
  </section>

  <section class="settings_group card card-accent accent-before">
    <h2 class="card-title">Roster and Names</h2>
    <div class="settings_group_settings">
      <p>
        <label for="supergroup-label">The full roster is a (or the)</label>
        <input id="supergroup-label" name="supergroup-label" type="text" class="not-mobile"
               value="<?php echo htmlspecialchars( supergroup_label(), ENT_QUOTES, 'UTF-8'); ?>"/>,
      </p>
      <p>
        <label for="partition-label">and a sub-division is a(n)</label>
        <input id="partition-label" name="partition-label"
               type="text" class="not-mobile"
               value="<?php echo htmlspecialchars(partition_label(), ENT_QUOTES, 'UTF-8'); ?>"/>.
      </p>

      <p>Show racer names as:<br/>
        <input type="radio" name="name-style" value="0" id="name-style-0" class="not-mobile"<?php
        echo $name_style == FULL_NAME ? ' checked="checked"' : '';
        ?>/><label for="name-style-0">First name and last name</label><br/>

        <input type="radio" name="name-style" value="1" id="name-style-1" class="not-mobile"<?php
        echo $name_style == FIRST_NAME_LAST_INITIAL ? ' checked="checked"' : '';
        ?>/><label for="name-style-1">First name and last initial</label>
      </p>

      <p>
          <input type="hidden" id="car-numbering" name="car-numbering"
                value="<?php echo read_raceinfo('car-numbering', '100+101'); ?>"/>
          Assigned car numbers start at
          <input type="radio" id="number-from-101" name="number-from" value="101"
                 class="do-not-post not-mobile"<?php
                      echo $car_numbering_smallest == 101 ? ' checked="checked"' : '';
            ?>/><label for="number-from-101">101</label>
          <input type="radio" id="number-from-1" name="number-from" value="1"
                 class="do-not-post not-mobile"<?php
                      echo $car_numbering_smallest == 1 ? ' checked="checked"' : '';
            ?>/><label for="number-from-1">1</label><br/>&nbsp; and
          <input type="checkbox" id="number-by-segment" name="number-by-segment"
                 class="do-not-post not-mobile"
                 <?php echo $car_numbering_mult == 0 ? '' : ' checked="checked"'; ?>/>
          <label for="number-by-segment">the hundreds place increments for each
                  <span class="partition-label"><?php echo partition_label_lc(); ?></span>.
          </label>
      </p>
    </div>
  </section>

  <section class="settings_group card card-accent accent-gold">
    <h2 class="card-title">Awards</h2>
    <div class="settings_group_settings">
      <p>
        <input id="n-pack" name="n-pack-trophies" type="number" min="0" max="20" class="not-mobile"
               value="<?php echo read_raceinfo('n-pack-trophies', 3); ?>"/>
        <label for="n-pack">Number of speed trophies at the
               <span class="supergroup-label"><?php echo supergroup_label_lc(); ?></span> level</label>
      </p>
      <p>
        <input id="n-den" name="n-den-trophies" type="number" min="0" max="20" class="not-mobile"
               value="<?php echo read_raceinfo('n-den-trophies', 3); ?>"/>
        <label for="n-den">Number of speed trophies per group</label>
      </p>
      <p>
        <input id="n-rank" name="n-rank-trophies" type="number" min="0" max="20" class="not-mobile"
               value="<?php echo read_raceinfo('n-rank-trophies', 0); ?>"/>
        <label for="n-rank">Number of speed trophies per subgroup</label>
      </p>
      <p>
        <input id="one-trophy-per" name="one-trophy-per" class="not-mobile"
                type="checkbox"<?php
                    if (read_raceinfo_boolean('one-trophy-per')) echo ' checked="checked"';?>/>
        <label>At most one trophy per racer?</label>
      </p>
      <p>
        <input id="use-xbs" name="use-xbs" class="not-mobile"
                type="checkbox"<?php if ($use_xbs) echo ' checked="checked"';?>/>
        <label>Offer "Exclusively By Scout" award?</label>
      </p>
      <p>
        <input id="xbs-award" name="xbs-award" type="text" class="not-mobile"
               value="<?php echo htmlspecialchars($xbs_award, ENT_QUOTES, 'UTF-8'); ?>"/>
        <label for="xbs-award">"Exclusively By Scout" award name (if used)</label>
      </p>
    </div>
  </section>

<?php
function photo_settings($purpose, $photo_dir_id, $photo_dir_value) {
    if (!locked_settings()) {
      // Label; then the folder, its status light and Browse on one row; then
      // any problem with the folder.
      echo '<p class="dir-label"><label for="'.$photo_dir_id.'">Folder for '.$purpose.'</label></p>'."\n";
      echo '<div class="dir-row">';
      echo '<input id="'.$photo_dir_id.'" name="'.$photo_dir_id.'" type="text" class="not-mobile"'
		   .' value="'.htmlspecialchars($photo_dir_value, ENT_QUOTES, 'UTF-8').'"/>'."\n";
      echo '<span id="'.$photo_dir_id.'_icon" class="status_icon"></span>'."\n";
      echo '<span class="photo_dir_choose"><input type="button" value="Browse"'
          .' class="not-mobile small-button"'
          .' onclick="browse_for_photo_directory(\'#'.$photo_dir_id.'\')"/>'
          .'</span>'."\n";
      echo "</div>\n";
      echo '<p class="photo_dir_status_message" id="'.$photo_dir_id.'_message"></p>';
    }
}

// The shape photos are taken in: the check-in cameras frame and crop to it.
function photo_aspect_select($repo_name, $label, $choices) {
  $id = 'photo-aspect-'.$repo_name;
  $current = photo_aspect($repo_name);
  echo '<p><label for="'.$id.'">'.$label.'</label>'."\n";
  echo '  <select id="'.$id.'" name="'.$id.'" data-wrapper-class="mselect-inline">'."\n";
  foreach ($choices as $value => $text) {
    echo '    <option value="'.$value.'"'.($value == $current ? ' selected="selected"' : '').'>'
        .htmlspecialchars($text, ENT_QUOTES, 'UTF-8')."</option>\n";
  }
  echo "  </select></p>\n";
}
?>

  <section class="settings_group card card-accent accent-brand">
    <h2 class="card-title">Photos</h2>
    <div class="settings_group_settings">
      <p id='images-dir-p'>
        <label for='images-dir'>Image set:</label>
        <?php emit_images_dir_select("id='images-dir' name='images-dir'"); ?>
      </p>
      <p><b>Now Racing</b> display:<br/>&nbsp;&nbsp;
        <input type="radio" name="photos-on-now-racing" value="0"
                    id="now-racing-photos-0" class="not-mobile"<?php
        echo $photos_on_now_racing ? '' : ' checked="checked"';
        ?>/><label for="now-racing-photos-0">No photos</label>&nbsp;
        <input type="radio" name="photos-on-now-racing" value="head"
                    id="now-racing-photos-head" class="not-mobile"<?php
        echo $photos_on_now_racing == "head" ? ' checked="checked"' : '';
        ?>/><label for="now-racing-photos-head">Racer photos</label>&nbsp;
        <input type="radio" name="photos-on-now-racing" value="car"
                    id="now-racing-photos-car" class="not-mobile"<?php
        echo $photos_on_now_racing == "car" ? ' checked="checked"' : '';
        ?>/><label for="now-racing-photos-car">Car photos</label>
      </p>
      <p><b>Race Schedule</b> display:<br/>&nbsp;&nbsp;
        <input id="show-car-photos-on-deck" name="show-car-photos-on-deck" class="not-mobile"
               type="checkbox"<?php if ($show_car_photos_on_deck) echo ' checked="checked"';?>/>
        <label>Car photos</label>
      </p>
      <p><b>Racer Results</b> display:<br/>&nbsp;&nbsp;
        <input id="show-racer-photos-rr" name="show-racer-photos-rr" class="not-mobile"
               type="checkbox"<?php if ($show_racer_photos_rr) echo ' checked="checked"';?>/>
        <label>Racer photos</label>&nbsp;

        <input id="show-car-photos-rr" name="show-car-photos-rr" class="not-mobile"
               type="checkbox"<?php if ($show_car_photos_rr) echo ' checked="checked"';?>/>
        <label>Car photos</label>
      </p>

      <?php
        photo_aspect_select('head', 'Racer photo shape:',
                            array('3:4' => '3:4 portrait',
                                  '4:5' => '4:5 portrait',
                                  '1:1' => 'Square',
                                  'none' => "The camera's own shape"));
        photo_aspect_select('car', 'Car photo shape:',
                            array('3:2' => '3:2 landscape',
                                  '4:3' => '4:3 landscape',
                                  '16:9' => '16:9 wide',
                                  '1:1' => 'Square',
                                  'none' => "The camera's own shape"));
      ?>
      <?php photo_settings('racer photos', 'photo-dir', photo_directory()); ?>
      <?php photo_settings('car photos', 'car-photo-dir', car_photo_directory()); ?>
    </div>
  </section>

  <!-- Saved as they change, by js/track-cameras-settings.js; the inputs have
       no names, so the settings form leaves them alone. -->
  <section class="settings_group card card-accent accent-during" id="cameras-group">
    <h2 class="card-title">Cameras and Replays</h2>
    <div class="settings_group_settings">
      <p class="settings-hint">The track cameras, by name (Start, Finish, Side...): set them
        up here before race day, with or without any kiosks running.  When a kiosk is given
        its name on the <a href="kiosk-dashboard.php">Kiosk Dashboard</a>, each camera it
        has can be made one of these; it then streams that camera whatever it's showing.
        Displays whose page has <b>Show replays</b> ticked (Kiosk Dashboard or Scene Editor)
        show the cameras that are on, one after another, in this order.  Length, showings
        and speed follow <b>Replay playback</b> below unless set for a camera.  A camera can instead be a
        <b>network camera</b> (an IP camera with an RTSP address), served to the displays by
        a video hub: a Raspberry Pi with the "video" role.</p>
      <div class="track-cameras-scroll">
      <table id="track-cameras-table">
        <thead>
          <tr><th>Order</th><th>Camera</th><th>On</th><th>Length</th><th>Showings</th>
              <th>Speed</th><th>Comes from</th><th></th></tr>
        </thead>
        <tbody></tbody>
      </table>
      </div>
      <p id="no-track-cameras-yet" class="hidden settings-hint">No track cameras yet.</p>
      <p class="add-camera-row">
        <input type="text" id="new-camera-name" class="not-mobile" maxlength="50"
               placeholder="Camera name" autocomplete="off"
               onkeydown="if (event.key == 'Enter') { event.preventDefault(); on_add_track_camera(); }"/>
        <input type="button" class="btn btn-secondary btn-sm" value="Add Camera"
               onclick="on_add_track_camera();"/>
      </p>
      <p><b>Replay playback</b></p>
      <p class="replay-playback">
        <label for="replay-skipback">Length of each replay</label>
        <!-- In milliseconds; must match as a string -->
        <select id="replay-skipback" name="replay-skipback" data-wrapper-class="mselect-inline"><?php
  $skipback = read_raceinfo('replay-skipback', '3000');
  foreach (array(500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000) as $ms) {
    echo "\n          <option value=\"$ms\"".($skipback == $ms ? ' selected="selected"' : '').'>'
        .sprintf('%.1f', $ms / 1000).' seconds</option>';
  } ?>
        </select>
      </p>
      <p class="replay-playback">
        <label for="replay-num-showings">Times each replay is shown</label>
        <select id="replay-num-showings" name="replay-num-showings" data-wrapper-class="mselect-inline"><?php
  $showings = read_raceinfo('replay-num-showings', '2');
  foreach (array(1, 2, 3) as $n) {
    echo "\n          <option value=\"$n\"".($showings == $n ? ' selected="selected"' : '').">$n</option>";
  } ?>
        </select>
      </p>
      <p class="replay-playback">
        <label for="replay-rate">Playback speed</label>
        <!-- As a percentage -->
        <select id="replay-rate" name="replay-rate" data-wrapper-class="mselect-inline"><?php
  $rate = read_raceinfo('replay-rate', '50');
  foreach (array(10 => '0.1x', 25 => '0.25x', 50 => '0.5x (half speed)', 75 => '0.75x', 100 => '1x (real time)') as $pct => $text) {
    echo "\n          <option value=\"$pct\"".($rate == $pct ? ' selected="selected"' : '').">$text</option>";
  } ?>
        </select>
      </p>
      <p><b>Replay displays</b></p>
      <ul id="replay-displays"></ul>
      <p>
        <label for="video-hub-url">Video hub (for network cameras)</label>
        <input id="video-hub-url" name="video-hub-url" type="text" class="not-mobile" size="40"
               placeholder="e.g. http://videohub.local/derbynet-video"
               value="<?php echo htmlspecialchars(read_raceinfo('video-hub-url', ''), ENT_QUOTES, 'UTF-8'); ?>"/>
      </p>
      <p class="settings-hint">Normally left empty: a DerbyNet Pi with the "video" role fills it
         in when it first checks in.</p>
      <p id="video-hub-status"></p>
    </div>
  </section>

  <section class="settings_group card card-accent accent-ink">
    <h2 class="card-title">Racing and Scoring</h2>
    <div class="settings_group_settings">
      <p>
        <label for="race-start-time">Race start time</label>
        <input id="race-start-time" name="race-start-time" type="text" class="not-mobile"
               placeholder="e.g. 10:00 AM"
               value="<?php echo htmlspecialchars(read_raceinfo('race-start-time', ''), ENT_QUOTES, 'UTF-8'); ?>"/>
      </p>
      <p class="settings-hint">Shown at the top of the Race Schedule page.  Leave it
         empty to hide it.</p>
      <p>
        <label for="n-times-per-lane">Times each racer runs in each lane</label>
        <select id="n-times-per-lane" name="n-times-per-lane" data-wrapper-class="mselect-inline">
<?php
  $n_times = intval(read_raceinfo('n-times-per-lane', 1));
  for ($n = 1; $n <= 6; ++$n) {
    echo '          <option'.($n == $n_times ? ' selected="selected"' : '').'>'.$n."</option>\n";
  }
?>
        </select>
      </p>
      <p class="settings-hint">When a round is scheduled on the Race Dashboard.  A
         Rounds Playlist sets this for each of its rounds.</p>
      <p>
        <input id="use-master-sched" name="use-master-sched" class="not-mobile" type="checkbox"<?php
            if ($use_master_sched) echo ' checked="checked"';?>/>
        <label>Interleave heats from different <?php echo group_label_lc(); ?>s</label>
      </p>
      <p>
        <input id="use-points" name="use-points" class="not-mobile" type="checkbox"<?php
            if (read_raceinfo_boolean('use-points')) echo ' checked="checked"';?>/>
        <label>Race by points (place) instead of by times?</label>
      </p>

      <p>Scoring method:</p>
        <input type='radio' name='scoring' id='scoring_avg' value='0' class="not-mobile"
                <?php if ($scoring == 0) echo 'checked="checked"'; ?>/>
        <label for='scoring_avg'>Average all heat times</label><br/>
        <input type='radio' name='scoring' id='scoring_drop' value='1' class="not-mobile"
                <?php if ($scoring == 1) echo 'checked="checked"'; ?>/>
        <label for='scoring_avg'>Drop slowest heat</label><br/>
        <input type='radio' name='scoring' id='scoring_fastest' value='2' class="not-mobile"
                <?php if ($scoring == 2) echo 'checked="checked"'; ?>/>
        <label for='scoring_avg'>Take single fastest heat</label>

      <p>
        <a href="#" class="small-button"
             onclick="on_scheduling_method_click(); return false;">Change Scheduling Method</a>
      </p>

    </div>
  </section>

  <!-- The "Our Pack" card on the About page (inc/about-pack.inc).  Saved in
       the database like every setting here. -->
  <section class="settings_group card card-accent accent-other" id="about-pack-group">
    <h2 class="card-title">Home and About Pages</h2>
    <div class="settings_group_settings">
      <p>
        <label for="home-banner-title"><b>Home page title</b></label>
        <input id="home-banner-title" name="home-banner-title" type="text" class="not-mobile"
               value="<?php echo htmlspecialchars(read_raceinfo('home-banner-title', 'DerbyNet'),
                                                  ENT_QUOTES, 'UTF-8'); ?>"/>
      </p>
      <p class="settings-hint">Shown in the banner at the top of the home page.</p>

      <p><label for="about-pack-html"><b>About page: Our Pack</b></label></p>
      <p class="settings-hint">HTML for the first card on the <a href="about.php">About</a>
         page, which anyone can see.  Leave it empty to hide the card.</p>
      <textarea id="about-pack-html" name="about-pack-html" rows="6" class="not-mobile"
                spellcheck="false"
                data-default="<?php echo htmlspecialchars(about_pack_default_html(), ENT_QUOTES, 'UTF-8'); ?>"
      ><?php echo htmlspecialchars(about_pack_html($db), ENT_QUOTES, 'UTF-8'); ?></textarea>
      <p>
        <a href="#" class="small-button"
           onclick="on_about_pack_default_click(); return false;">Use the Default Text</a>
      </p>
    </div>
  </section>

  <!-- The Welcome kiosk page (kiosks/welcome.kiosk); see inc/welcome.inc -->
  <section class="settings_group card card-accent accent-other" id="welcome-group">
    <h2 class="card-title">Welcome Screen</h2>
    <div class="settings_group_settings">
      <p class="settings-hint">What the <b>welcome</b> kiosk page shows.</p>
<?php
  $welcome_mode = welcome_mode();
  $welcome_image_url = welcome_image_url();
  foreach (array('pack' => 'The Our Pack text from the About page (above)',
                 'image' => 'A picture, filling the screen',
                 'html' => 'Other text') as $value => $text) {
    echo '<p><input type="radio" name="welcome-kiosk" value="'.$value.'"'
        .' id="welcome-kiosk-'.$value.'" class="not-mobile"'
        .($value == $welcome_mode ? ' checked="checked"' : '').'/>'
        .'<label for="welcome-kiosk-'.$value.'">'.$text."</label></p>\n";
  }
?>
      <div id="welcome-image-controls">
        <p><img id="welcome-image-preview" alt="The welcome picture"<?php
            echo $welcome_image_url === false ? ' class="hidden"' : ' src="'.$welcome_image_url.'"'; ?>/></p>
        <p>
          <input id="welcome-image-file" type="file" accept="image/png,image/jpeg,image/gif"
                 class="hidden"/>
          <a href="#" class="small-button"
             onclick="$('#welcome-image-file').trigger('click'); return false;">Upload a Picture</a>
          <span id="welcome-image-message" class="settings-hint">PNG, JPEG or GIF; a wide one
            (like 1920 x 1080) fills a TV.</span>
        </p>
      </div>
      <div id="welcome-html-controls">
        <p><label for="welcome-html"><b>HTML</b></label></p>
        <textarea id="welcome-html" name="welcome-html" rows="6" class="not-mobile"
                  spellcheck="false"
        ><?php echo htmlspecialchars(read_raceinfo('welcome-html', ''), ENT_QUOTES, 'UTF-8'); ?></textarea>
      </div>
      <p><a href="kiosk.php?page=kiosks/welcome.kiosk" target="_blank">See the welcome screen</a></p>
    </div>
  </section>

  <!-- The network visitors join to vote and follow the race; shown on the
       Join Wi-Fi kiosk page (kiosks/join-wifi.kiosk) -->
  <section class="settings_group card card-accent accent-before" id="visitor-wifi-group">
    <h2 class="card-title">Visitor Wi-Fi</h2>
    <div class="settings_group_settings">
      <p>
        <label for="visitor-wifi-name"><b>Network name</b></label>
        <input id="visitor-wifi-name" name="visitor-wifi-name" type="text" class="not-mobile"
               value="<?php echo htmlspecialchars(read_raceinfo('visitor-wifi-name', ''), ENT_QUOTES, 'UTF-8'); ?>"/>
      </p>
      <p>
        <label for="visitor-wifi-password"><b>Password</b></label>
        <input id="visitor-wifi-password" name="visitor-wifi-password" type="text" class="not-mobile"
               autocomplete="off"
               value="<?php echo htmlspecialchars(read_raceinfo('visitor-wifi-password', ''), ENT_QUOTES, 'UTF-8'); ?>"/>
      </p>
      <p class="settings-hint">Shown on the <b>Join Wi-Fi</b> kiosk page (choose it on
        the Kiosk Dashboard), with a QR code that joins phones to the network and one
        that opens DerbyNet.  Leave the password empty for an open network.</p>
    </div>
  </section>
</form>
</div>

<div id="lane_colors_modal" class="modal_dialog hidden block_buttons">
  <p>Some tracks mark lanes by color rather than number.</p>
  <input id='lane-colors' name='lane-colors' type='hidden'
         />
  <form id="lane_colors_modal_form">
  </form>
</div>

<div id="scheduling_method_modal" class="modal_dialog wide_modal hidden block_buttons">
      <p>Scheduling method:</p>
        <input type='radio' name='schedule-method' id='schedule-method-normal'
                value='normal' class="do-not-post not-mobile"
                <?php if ($schedule_method == 'normal') echo 'checked="checked"'; ?>/>
        <label for='schedule-method-normal'>Normal scheduling</label>
        <p class="schedule_method_note">Prefer this unless you have a
                reason to need one of the other choices.</p>

        <input type='radio' name='schedule-method' id='schedule-method-abbreviated'
                value='abbreviated' class="do-not-post not-mobile"
                <?php if ($schedule_method == 'abbreviated') echo 'checked="checked"'; ?>/>
        <label for='schedule-method-abbreviated'>Abbreviated single-run-per-car schedule</label>
        <p class="schedule_method_note">Each car runs just once in a round.
                Sometimes useful for preliminary rounds if you have a very large field.</p>

        <input type='radio' name='schedule-method' id='schedule-method-rotation'
                value='rotation' class="do-not-post not-mobile"
                <?php if ($schedule_method == 'rotation') echo 'checked="checked"'; ?>/>
        <label for='schedule-method-rotation'>Lane rotation scheduling</label>
        <p class="schedule_method_note">Cars shift over one lane for each heat, e.g.,
                A-B-C-D is followed by B-C-D-E, then C-D-E-F, etc.  Racers meet
                fewer competitors head to head, but this method may be slightly
                easier for an inexperienced race crew to manage.</p>


        <input id="max-runs-per-car" type="hidden" name="max-runs-per-car"
               value="<?php echo read_raceinfo("max-runs-per-car", 0); ?>"/>
        <input id="rotation-schedule" type="hidden" name="rotation-schedule"
               value="<?php echo (read_raceinfo_boolean('rotation-schedule')) ? "1" : "0";?>"/>

      <form id="scheduling_method_modal_form">
        <input type='submit' value='Close'/>
      </form>
</div>

<?php require('inc/chooser.inc'); ?>

<?php require('inc/timer-settings-modal.inc'); ?>
</body>
</html>
