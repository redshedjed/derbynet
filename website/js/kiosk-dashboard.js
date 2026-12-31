var g_unclaimed_scene_kiosk_names;

function on_new_kiosk_window_button() {
  window.open("kiosk.php?address=localhost+" + (100000 + Math.floor(Math.random() * 100000)), "_blank");
}
$(function() { $("#new_kiosk_window_button").on('click', on_new_kiosk_window_button); });

// "Be a Kiosk": log this device out (kiosks run without a login), then become
// a kiosk.
function on_be_a_kiosk_button() {
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'role.login', name: '', password: ''},
          complete: function() { window.location.href = 'kiosk.php'; }
         });
}
$(function() { $("#be_a_kiosk_button").on('click', on_be_a_kiosk_button); });


//////////////////////////////////////////////////////////////////////////
// Polling for kiosk dashboard
//////////////////////////////////////////////////////////////////////////
function poll_kiosk_all() {
  $.ajax(g_action_url,
         {type: 'GET',
          data: {query: 'poll.kiosk.all'},
          success: function(data) {
            if (data["cease"]) {
              window.location.href = '../index.php';
              return;  // Without setting the next timeout
            }
            setTimeout(poll_kiosk_all, 2000);
            process_polled_data(data);
          },
          error: function() {
            setTimeout(poll_kiosk_all, 2000);
          }
         });
}

$(function() { poll_kiosk_all(); });


//////////////////////////////////////////////////////////////////////////
// Construct dynamic elements for kiosk dashboard
//////////////////////////////////////////////////////////////////////////
// The polling rate for the page is relatively fast, and each time
// causes a rewrite of everything for all the kiosks.  If the user has
// opened the <select> element for choosing a page to present on a
// kiosk, rewriting the control will cause the user's action to be
// ignored.  To combat this, we only update the kiosk groups when
// there's a detectable change, and for that, we keep a hash of what
// the last state of the kiosk data was.
var g_kiosk_hash = -1;
// The track cameras' names, from Settings > Cameras
var g_track_cameras = [];

function hash_string(hash, str) {
  for (i = 0; i < str.length; i++) {
	var ch = str.charCodeAt(i);
	hash = ((hash<<5)-hash)+ch;
	hash = hash & hash; // Convert to 32bit integer
  }
  return hash;
}

function process_polled_data(data) {
  if (data.hasOwnProperty('outcome') && data.outcome.summary != 'success') {
    console.log('Failure:', data.outcome);
    return;
  }
  var pages = data['kiosk-pages'];
  var kiosks = data['kiosks'];
  if (pages) {
    g_kiosk_page_choices = pages;  // (for js/kiosk-parameters.js)
  }
  if (data.hasOwnProperty('track-cameras')) {
    g_track_cameras = data['track-cameras'];
  }
  for (var i = 0; i < kiosks.length; ++i) {
    kiosks[i].parameters = kiosks[i].hasOwnProperty('parameters') && kiosks[i].parameters
      ? JSON.parse(kiosks[i].parameters) : {};
  }

  if (data.hasOwnProperty('current-scene')) {
    current_scene = data['current-scene'];
    if (current_scene != g_current_scene) {
      g_current_scene = current_scene;
      // The scene dropdown is in the banner
      $("#banner-scene-select").val(g_current_scene == '' ? -1 : g_current_scene);
    }
  }

  var hash = 0;
  for (var i = 0; i < kiosks.length; ++i) {
    var kiosk = kiosks[i];
    hash = hash_string(hash, kiosk.name);
    hash = hash_string(hash, kiosk.address);
    hash = hash_string(hash, kiosk.last_contact);
    hash = hash_string(hash, kiosk.page);
    hash = hash_string(hash, JSON.stringify(kiosk.parameters));
    hash = hash_string(hash, JSON.stringify(kiosk.stations || []));
    hash = hash_string(hash, JSON.stringify(kiosk.devices || []));
    hash = hash_string(hash, JSON.stringify(kiosk.cameras || []));

    $("#kiosk_control_group .kiosk_control .reload p.reloading").eq(i)
      .toggleClass('hidden', !kiosk.reload);
  }
  hash = hash_string(hash, JSON.stringify(g_track_cameras));
  if (hash != g_kiosk_hash) {
    g_kiosk_hash = hash;
    generate_kiosk_control_group(pages, kiosks);
    $("#kiosk_control_group").trigger("create");
  }
}

// pages: array of {brief:, path:}
// kiosks: array of {name:, address:, madlib: last_contact:, page:, parameters:}
function generate_kiosk_control_group(pages, kiosks) {
  $("#kiosk_control_group").empty();
  if (kiosks.length == 0) {
    $("#kiosk_control_group").append(
      "<p class='notice notice-info'><b>No kiosks yet.</b>  On a TV or display, open"
        + " DerbyNet and use <b>Make this device a display</b> below, or open a"
        + " <b>New Kiosk Window</b> here.</p>");
  } else {
    for (var i = 0; i < kiosks.length; ++i) {
      generate_kiosk_control(i, kiosks[i], pages);
    }
  }
}

// Generates a block of controls for a single kiosk.
// index is just a sequential counter used for making unique control names.
// kiosk describes the kiosk's state: {name:, address:, madlib:, last_contact:, age:, page:, parameters:}
// pages is an array of {path:, brief:} objects, as produced by parse_kiosk_pages.
function generate_kiosk_control(index, kiosk, pages) {
  // A card per kiosk (css/kiosk-dashboard.css lays out the two parts).  At
  // the left, who it is: its name, its buttons and the settings every page
  // has.  At the right, what it's showing, and that page's own settings.
  var kiosk_control = $("<div class='card card-accent accent-during kiosk_control'/>");
  var assigned = kiosk.name.length > 0;

  // Who: the assigned name, or its number ("Kiosk 427") until one is assigned
  var kiosk_ident = $("<div class='kiosk-ident'/>");
  kiosk_ident.append("<p class='kiosk_names'><span class='kiosk_control_name'></span>"
                     + " <span class='kiosk_control_address'></span></p>");
  kiosk_ident.find(".kiosk_control_name").text(kiosk.name);
  kiosk_ident.find(".kiosk_control_address")
    .text(kiosk.madlib).toggleClass("de-emphasize", assigned);
  if (!assigned) {
    kiosk_ident.find(".kiosk_names").append(" <span class='badge'>No name</span>");
  }
  if (kiosk.age > 5) {
    kiosk_ident.append(
      $("<p class='last_contact'/>")
        .append($("<span class='badge badge-warning'/>").text("No contact for " + kiosk.age + "s")));
  }
  // A track camera or photo stand says how it's doing
  station_status_lines(kiosk_ident, kiosk);

  // Assign (a location, as its name), Unassign and Reload.  Until it has a
  // location, Assign is the one to press, and there's nothing to unassign.
  kiosk_ident.append($("<div/>").addClass('reload')
                     .append($("<input type='button' class='btn btn-sm' value='Assign'/>")
                             .addClass(assigned ? 'btn-secondary' : 'btn-primary')
                             .attr('title', 'Give this display a location (Kiosk Editor) as its name')
                             .on('click', function() {
                               show_kiosk_naming_modal(kiosk.address ? kiosk.address.toString() : '',
                                                       kiosk.name, kiosk);
                             }))
                     .append($("<input type='button' class='btn btn-secondary btn-sm' value='Unassign'/>")
                             .prop('disabled', !assigned)
                             .attr('title', assigned ? 'Take this display off ' + kiosk.name
                                                     : 'This display has no location')
                             .on('click', function() {
                               handle_name_kiosk(kiosk.address ? kiosk.address.toString() : '', '');
                             }))
                     .append($("<input type='button' class='btn btn-secondary btn-sm'"
                               + " value='Reload' onclick='reload_kiosk(this)'/>")
                             .attr('kiosk-address', kiosk.address))
                     .append($("<p class='reloading'>Reloading&hellip;</p>")
                             .toggleClass('hidden', !kiosk.reload)));
  var common = $("<div class='kiosk-common'/>").appendTo(kiosk_ident);
  kiosk_ident.appendTo(kiosk_control);

  var kiosk_select = $("<div class='kiosk-select'/>");
  kiosk_select.append("<label for=\"kiosk-page-" + index + "\">Displaying</label>");
  var sel = $("<select id=\"kiosk-page-" + index + "\" name=\"kiosk-page-" + index + "\""
              + " data-kiosk-address=\"" + kiosk.address + "\""
              + " onchange=\"handle_assign_kiosk_page_change(this)\""
              + "/>");
  for (var i = 0; i < pages.length; ++i) {
    opt = $("<option value=\"" + pages[i].full + "\">" + pages[i].brief + "</option>");
    if (kiosk.page == pages[i].full) {
      opt.prop("selected", true);
    }
    sel.append(opt);
  }

  sel.appendTo(kiosk_select);
  mobile_select(sel);

  decorate_kiosk_page(kiosk.page, kiosk_select, kiosk.parameters,
                      function(params) {
                        post_new_params(kiosk, params);
                      },
                      // (So a camera page can offer this kiosk's own cameras)
                      kiosk,
                      // The settings every page has go at the left
                      common);

  kiosk_camera_rows(kiosk_select, kiosk);

  kiosk_select.appendTo(kiosk_control);

  kiosk_control.appendTo("#kiosk_control_group");
}

//////////////////////////////////////////////////////////////////////////
// The kiosk's cameras, as track cameras
//////////////////////////////////////////////////////////////////////////

// For each camera the kiosk has, a dropdown choosing which track camera
// (Settings > Cameras) it is, or none.  The kiosk then streams it under that
// name, whatever page it shows.  Shown on the kiosk's card and when it's
// assigned a name.
function kiosk_camera_rows(container, kiosk) {
  var devices = (kiosk.devices || []).slice();
  // A camera assigned before, but not reported now (unplugged?)
  (kiosk.cameras || []).forEach(function(cam) {
    if (devices.indexOf(cam.device) < 0) {
      devices.push(cam.device);
    }
  });
  if (devices.length == 0) {
    return;
  }
  if (g_track_cameras.length == 0) {
    $("<p class='kiosk-camera-note text-muted'/>")
      .append(document.createTextNode('Has ' + devices.length + ' camera'
                                      + (devices.length == 1 ? '' : 's') + '.  To use '
                                      + (devices.length == 1 ? 'it' : 'them')
                                      + ' as a track camera, add the cameras in '))
      .append($("<a href='settings.php'>Settings &gt; Cameras</a>"))
      .append(document.createTextNode('.'))
      .appendTo(container);
    return;
  }
  devices.forEach(function(device) {
    var current = (kiosk.cameras || []).find(function(cam) { return cam.device == device; });
    var id = 'kiosk-camera-' + Math.floor(Math.random() * 1000000);
    var row = $("<div class='kiosk-param-row kiosk-camera-row'/>").appendTo(container);
    row.append($("<label/>").attr('for', id).text(device));
    var select = $("<select/>").attr('id', id).appendTo(row);
    select.append($("<option value=''/>").text('Not a track camera'));
    g_track_cameras.forEach(function(name) {
      select.append($("<option/>").val(name).text(name + ' camera'));
    });
    select.val(current ? current.name : '');
    select.on('change', function() {
      assign_kiosk_camera(kiosk.address, device, current ? current.name : '', select.val());
    });
    mobile_select(select);
  });
}

// Makes the kiosk's camera `device` the track camera `name` ('' for none),
// replacing `previous` (the track camera it was, if any)
function assign_kiosk_camera(address, device, previous, name) {
  var data = {action: 'track-camera.edit', op: 'assign'};
  if (name) {
    Object.assign(data, {name: name, kiosk: address, device: device});
  } else if (previous) {
    Object.assign(data, {name: previous, kiosk: ''});
  } else {
    return;
  }
  $.ajax(g_action_url, {type: 'POST', data: data,
                        success: function() { g_kiosk_hash = -1; }});
}

//////////////////////////////////////////////////////////////////////////
// Controls for assigning pages to kiosks
//////////////////////////////////////////////////////////////////////////

// The scene is changed from the banner's dropdown (inc/banner.inc), which
// announces the result: show the kiosks' new pages right away.
$(function() {
  document.addEventListener('derbynet-scene-applied', function(event) {
    process_polled_data(event.detail);
  });
});

// sel is the <select data-kiosk-address> input element
function handle_assign_kiosk_page_change(sel) {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'kiosk.assign',
                 address: sel.getAttribute('data-kiosk-address'),
                 page: sel.value},
          success: function(data) {
            process_polled_data(data);
          },
         });
}

// The Assign window: a button per location; a click assigns it and closes
// the window.  Its cameras, as track cameras, are applied as they're chosen.
function show_kiosk_naming_modal(address, name, kiosk) {
  $("#kiosk_modal_kiosk").text(kiosk ? (kiosk.name || kiosk.madlib || '') : name);
  $("#kiosk_modal_cameras").empty();
  if (kiosk) {
    kiosk_camera_rows($("#kiosk_modal_cameras"), kiosk);
  }
  var names = $("#preferred_kiosk_names").empty();
  if (g_all_scene_kiosk_names.length == 0) {
    names.append($("<p class='kiosk-modal-note'/>")
                 .append(document.createTextNode('There are no locations yet: add them in the '))
                 .append($("<a href='kiosk-editor.php'>Kiosk Editor</a>"))
                 .append(document.createTextNode('.')));
  }
  g_all_scene_kiosk_names.forEach(function(loc) {
    names.append($("<div class='kiosk-name-prefill-button' role='button' tabindex='0'/>")
                 .text(loc)
                 .toggleClass('current', loc == name)
                 .attr('title', loc == name ? 'Its location now' : 'Make it ' + loc)
                 .on('click keydown', function(event) {
                   if (event.type == 'keydown' && event.key != 'Enter' && event.key != ' ') return;
                   handle_name_kiosk(address, loc);
                   return false;
                 }));
  });
  show_modal("#kiosk_modal", function(event) { return false; });
}

function handle_name_kiosk(address, name) {
  if ($("#kiosk_modal").is(":visible")) {
    close_modal("#kiosk_modal");
  }
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'kiosk.assign',
                 address: address,
                 name: name},
          success: function(data) {
            process_polled_data(data);
          },
         });
}

//////////////////////////////////////////////////////////////////////////
// Controls for the kiosk parameter for classes (please_check_in display)
//////////////////////////////////////////////////////////////////////////

function post_new_params(kiosk, new_params) {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'kiosk.assign',
                 address: kiosk.address,
                 params: JSON.stringify(new_params)},
          success: function(data) {
            console.log('After post_new_params:', data);
            process_polled_data(data);
          },
         });
}

function reload_kiosk(btn) {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'kiosk.reload',
                 address: $(btn).attr('kiosk-address')},
          success: function() {
            console.log('kiosk.reload for ' + $(btn).attr('kiosk-address'));
            $(btn).closest(".reload").find("p.reloading").removeClass('hidden');
          },
         });
}
