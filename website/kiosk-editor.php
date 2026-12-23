<?php @session_start();
// The Kiosk Editor: the locations a display can be ('Main' -- the TV by the
// track, 'Lobby', ...).  Scenes say what each location shows, and on the
// Kiosk Dashboard each display is given one of these as its name.
// $_GET['back'], if Back should go somewhere other than the Kiosk Dashboard.

require_once('inc/data.inc');
require_once('inc/authorize.inc');
session_write_close();
require_once('inc/banner.inc');
require_once('inc/kiosks.inc');
require_once('inc/scenes.inc');

require_permission(SET_UP_PERMISSION);

$locations = kiosk_locations();

// Which display (if any) has each location as its name right now
$displays = array();
foreach (all_kiosks() as $kiosk) {
  if ($kiosk['name'] !== '') {
    $displays[strtolower($kiosk['name'])][] = $kiosk;
  }
}

function h($s) {
  return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}
?><!DOCTYPE html>
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/>
<title>Kiosk Editor</title>
<?php require('inc/stylesheet.inc'); ?>
<script type="text/javascript" src="js/jquery.js"></script>
<script type="text/javascript" src="js/jquery-migrate.js"></script>
<style type="text/css">
.kiosk-editor .intro {
  margin: 0 0 var(--space-3) 0;
  color: var(--color-text-muted);
}
.location {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--space-2) var(--space-3);
  align-items: center;
  padding: var(--space-3) 0;
  border-top: 1px solid var(--gray-200);
}
.location:first-of-type {
  border-top: none;
}
.location .fields {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.location input[name=name] {
  flex: 0 1 200px;
  font-weight: var(--weight-semibold);
}
.location .replays-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  white-space: nowrap;
}
.location input[type=text],
#add-location input[type=text] {
  box-sizing: border-box;
  padding: 6px 10px;
  font-size: var(--text-base);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}
.location .shown-on {
  grid-column: 1;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
.location .shown-on b {
  color: var(--color-success);
}
.location .buttons {
  grid-column: 2;
  grid-row: 1 / span 2;
  display: flex;
  gap: var(--space-1);
}
.location .status {
  align-self: center;
  font-size: var(--text-sm);
  color: var(--color-success);
  opacity: 0;
  transition: opacity .3s;
}
.location .status.shown {
  opacity: 1;
}
.location.invalid .status {
  color: var(--color-danger);
}
.location.invalid input[name=name] {
  border-color: var(--color-danger);
}
#add-location {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
  margin-top: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--gray-200);
}
#message {
  min-height: 1.4em;
  margin: var(--space-2) 0 0 0;
  color: var(--color-danger);
}
</style>
<script type="text/javascript">
// Changes are sent one after another, in order.  A name is saved when its box
// is left (or Enter is pressed), and Show replays when it's ticked, without
// reloading the page, so nothing else typed is lost.  Moving, deleting and
// adding reload the page, once whatever was being typed is saved.
var g_sending = Promise.resolve();

function kiosk_location(data) {
  data.action = 'kiosk.location';
  var sent = g_sending.then(function() {
    return new Promise(function(resolve) {
      $.ajax('action.php', {type: 'POST', data: data,
        success: function(json) {
          var ok = json.outcome.summary == 'success';
          $("#message").text(ok ? '' : json.outcome.description);
          resolve(ok);
        },
        error: function() {
          $("#message").text("Couldn't reach the server; the change wasn't saved.");
          resolve(false);
        }});
    });
  });
  g_sending = sent;
  return sent;
}
function reload_after(data) {
  kiosk_location(data).then(function(ok) { if (ok) location.reload(); });
}
function location_row(el) {
  return $(el).closest('.location');
}
function show_status(row, text) {
  var status = row.find('.status');
  status.text(text).addClass('shown');
  clearTimeout(status.data('timer'));
  if (text == 'Saved') {
    status.data('timer', setTimeout(function() { status.removeClass('shown'); }, 2000));
  }
}
function save_name(input) {
  var row = location_row(input), name = row.attr('data-name'), new_name = $(input).val().trim();
  if (new_name == name) {
    row.removeClass('changed');
    return;
  }
  row.attr('data-name', new_name);   // (so a move or a later change uses the new name)
  show_status(row, 'Saving…');
  kiosk_location({op: 'edit', name: name, new_name: new_name}).then(function(ok) {
    if (ok) {
      row.removeClass('changed invalid');
      show_status(row, 'Saved');
    } else {
      row.attr('data-name', name);   // still called this; the box keeps what was typed
      row.addClass('invalid');
      show_status(row, 'Not saved');
    }
  });
}
function on_delete(button) {
  var row = location_row(button);
  if (confirm('Delete the location "' + row.attr('data-name') + '"?  It will be taken out'
              + ' of every scene, and a display named for it will have no name.')) {
    reload_after({op: 'delete', name: row.attr('data-name')});
  }
}
function on_move(button, delta) {
  var names = $(".location").map(function() { return $(this).attr('data-name'); }).get();
  var i = names.indexOf(location_row(button).attr('data-name'));
  var j = i + delta;
  if (0 > j || j >= names.length) return;  // (no less-than: the page must parse as XML)
  names.splice(j, 0, names.splice(i, 1)[0]);
  reload_after({op: 'order', names: names.join(',')});
}
// Replays over this location's display: saved at once; the display picks it
// up within a few seconds.
function on_replays(checkbox) {
  var row = location_row(checkbox);
  kiosk_location({op: 'replays', name: row.attr('data-name'),
                  on: checkbox.checked ? 1 : 0}).then(function(ok) {
    if (ok) {
      show_status(row, 'Saved');
    } else {
      checkbox.checked = !checkbox.checked;
    }
  });
}
function on_add() {
  reload_after({op: 'add', name: $("#new-name").val()});
  return false;
}
$(function() {
  $(".location input[name=name]")
    .on('input', function() { location_row(this).addClass('changed'); })
    // (change: when the box is left, or Enter is pressed, having been changed)
    .on('change', function() { save_name(this); })
    .on('keydown', function(e) { if (e.key == 'Enter') $(this).trigger('blur'); });
});
</script>
</head>
<body>
<?php make_banner('Kiosk Editor', isset($_GET['back']) ? $_GET['back'] : 'kiosk-dashboard.php'); ?>

<div class="page-content kiosk-editor">
<section class="card card-accent accent-during">
  <h2 class="card-title">Kiosk Locations</h2>
  <p class="intro">The places a display can be: the TV by the track, the one in the
    lobby, the screen at the awards stage.  The
    <a href="scenes.php?back=kiosk-editor.php">Scene Editor</a> sets what each location
    shows in each scene.  On the Kiosk Dashboard, give each display its location with
    <b>Assign Name</b>.  <b>Show replays</b> plays the track cameras' replay over whatever
    that display shows, at the end of each heat (cameras are set up in
    <a href="settings.php">Settings &gt; Cameras</a>; which kiosk's camera is which is
    chosen when you assign the kiosk its name).</p>

<?php foreach ($locations as $i => $loc) {
  $here = isset($displays[strtolower($loc['name'])]) ? $displays[strtolower($loc['name'])] : array();
?>
  <div class="location" data-name="<?php echo h($loc['name']); ?>">
    <div class="fields">
      <input type="text" name="name" value="<?php echo h($loc['name']); ?>"
             placeholder="Kiosk Name" aria-label="Kiosk Name"/>
      <label class="replays-toggle"
             title="Play track-camera replays over whatever this display shows">
        <input type="checkbox" onchange="on_replays(this);"<?php
          if (!empty($loc['replays'])) echo ' checked="checked"'; ?>/>
        Show replays
      </label>
      <span class="status" role="status" aria-live="polite"></span>
    </div>
    <div class="shown-on">
<?php if (count($here) > 0) { ?>
      Shown on <b><?php echo h(implode(', ', array_map(function($k) { return $k['madlib']; }, $here))); ?></b>
<?php } else { ?>
      No display here yet
<?php } ?>
    </div>
    <div class="buttons">
      <input type="button" class="btn btn-secondary btn-sm" value="&#x25B2;" title="Move up"
             onclick="on_move(this, -1);"<?php if ($i == 0) echo ' disabled="disabled"'; ?>/>
      <input type="button" class="btn btn-secondary btn-sm" value="&#x25BC;" title="Move down"
             onclick="on_move(this, 1);"<?php if ($i == count($locations) - 1) echo ' disabled="disabled"'; ?>/>
      <input type="button" class="btn btn-danger btn-sm" value="Delete" onclick="on_delete(this);"/>
    </div>
  </div>
<?php } ?>

  <form id="add-location" onsubmit="return on_add();">
    <input type="text" id="new-name" placeholder="Kiosk Name"
           aria-label="Kiosk Name"/>
    <input type="submit" class="btn btn-sm" value="Add Location"/>
  </form>
  <p id="message"></p>
</section>
</div>
</body>
</html>
