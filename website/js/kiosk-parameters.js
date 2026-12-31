//////////////////////////////////////////////////////////////////////////
// Handling for setting specific kiosk pages' parameters
//////////////////////////////////////////////////////////////////////////

// "decorate" functions add controls (most often a "Configure" button) to the
// passed-in div for the kiosk.

// Things like modal dialogs are defined in kiosk-dashboard.php, and each kiosk
// page requiring parameter handling registers a page handler here.  Ideally
// we'd prefer that each kiosk page be able to supply its own arbitrary
// configuration UI, but this implementation isn't nearly that modular.
//
// TODO Find a better way to express this in javascript, so that each function
// has a definition and there's no need for all the 'in' testing at the call
// sites.
//
// A kiosk page handler defines a decorate method:
// // Adds any controls desired for custom configuration
// //    kiosk_div is the <div> to which the page handler should add any desired
// //        configuration controls (e.g., a Configure button that activates a
// //        modal dialog).
// //    parameters are the current parameter values for the kiosk page (if any)
// //    callback is a function to receive new parameter values (json) if they change
// decorate = function(kiosk_div, parameters, callback) {}

var g_kiosk_page_handlers = {};

// The kiosk pages, [{brief:, full:}], for a page's controls that name another
// page (Please Check In's "then show"): set by the Kiosk Dashboard (from its
// poll) and the Scene Editor.
var g_kiosk_page_choices = [];

// Settings any page can have, each a tick box below the page's own controls:
// [key, label, pages that don't offer it, pages that show it grayed out (it
// can't apply, but leaving it there keeps the card from changing shape)].  Show replays plays the track
// cameras' replays over the page at the end of each heat (inc/replay-kiosk.inc);
// it's set here, with the page, so a scene can turn replays on and off.
var k_common_kiosk_settings = [
  ['wifi_qr', 'Show Wi-Fi QR codes', ['kiosks/photo-stand.kiosk'], ['kiosks/join-wifi.kiosk']],
  ['next_round', 'Show next round', ['kiosks/photo-stand.kiosk']],
  ['replays', 'Show replays', ['kiosks/photo-stand.kiosk']]
];

// Adds the controls for a kiosk showing page: the page's own (its handler's
// decorate, if it has one), then the common settings above.
// Used by the Kiosk Dashboard and the Scene Editor.  kiosk is passed on to
// the page's handler (the Kiosk Dashboard's kiosk; none in the Scene Editor).
// The common settings go in common_div, if given (the Kiosk Dashboard puts
// them at the left of the card), else in kiosk_div.
function decorate_kiosk_page(page, kiosk_div, parameters, callback, kiosk, common_div) {
  page = (page || '').replace(/\\/g, '/');
  parameters = parameters || {};
  // A page's own controls often send just their own settings: keep the
  // common ones with them
  var with_common = function(new_params) {
    var p = Object.assign({}, new_params);
    k_common_kiosk_settings.forEach(function(setting) {
      if (parameters[setting[0]]) {
        p[setting[0]] = true;
      } else {
        delete p[setting[0]];
      }
    });
    return p;
  };
  var handler = g_kiosk_page_handlers[page];
  if (handler && handler.decorate) {
    handler.decorate(kiosk_div, parameters,
                     function(new_params) { callback(with_common(new_params)); },
                     kiosk);
  }
  if (!page) {
    return;
  }
  k_common_kiosk_settings.forEach(function(setting) {
    var key = setting[0];
    if (setting[2].indexOf(page) >= 0) {
      return;
    }
    var grayed = (setting[3] || []).indexOf(page) >= 0;
    $("<div class='kiosk-param-row'/>").addClass('kiosk-' + key.replace('_', '-') + '-row')
      .toggleClass('disabled', grayed)
      .attr('title', grayed ? 'This page shows them already' : null)
      .append($("<label/>")
              .append($("<input type='checkbox'/>")
                      .prop('checked', !grayed && !!parameters[key])
                      .prop('disabled', grayed)
                      .on('change', function() {
                        var p = Object.assign({}, parameters);
                        if (this.checked) {
                          p[key] = true;
                        } else {
                          delete p[key];
                        }
                        callback(p);
                      }))
              .append(document.createTextNode(' ' + setting[1])))
      .appendTo(common_div || kiosk_div);
  });
}


// If there are any classids specified in the parameter, attach a <p> element to
// kiosk_div to describe the current setting.
function add_classids_description(parameters, kiosk_div) {
  if (parameters.hasOwnProperty('classids')) {
    var s = '';
    var classids = parameters.classids;
    for (var i = 0; i < classids.length; ++i) {
      s += ', ' + $("label[for='config-class-" + classids[i] + "']").text();
    }
    $('<p class="parameters"/>').text(s.substring(2)).appendTo(kiosk_div);
  }
}

// Update the UI controls to show the current set of classids
function populate_classids(parameters) {
  if (parameters.classids) {
    $("#config_classes_modal input[type='checkbox']").prop("checked", false);
    var classids = parameters.classids;
    for (var i = 0; i < classids.length; ++i) {
      $("#config-class-" + classids[i])
        .prop("checked", true);
    }
  } else {
    $("#config_classes_modal input[type='checkbox']").prop("checked", true);
  }
  $("#config_classes_modal input[type='checkbox']").each(function() {
    $(this).parent().toggleClass('checked', $(this).is(":checked"));
  });
  flipswitch_refresh($("#config_classes_modal input[type='checkbox']"));
}

// Extract classids from user's choices in the UI
function compute_classids() {
  var classids = [];
  $("#config_classes_modal input[type='checkbox']").each(function() {
    if ($(this).is(":checked")) {
      classids.push(parseInt($(this).data("classid")));
    }
  });

  return classids;
}


//////////////////////////////////////////////////////////////////////////
// please-check-in
//////////////////////////////////////////////////////////////////////////

function decorate_please_check_in(kiosk_div, parameters, callback) {
  $('<input type="button" class="btn btn-secondary btn-sm" value="Configure"/>')
    .on("click", /* selector */null, /* data: */{parameters: parameters, callback: callback},
        /* handler */ show_config_please_check_in)
    .appendTo(kiosk_div);
  add_classids_description(parameters, kiosk_div);
}

// Uses #config_classes_modal with slideshow-specific stuff turned off
function show_config_please_check_in(event) {
  $("#slideshow_div").addClass('hidden');
  populate_classids(event.data.parameters);
  show_modal("#config_classes_modal", function(ev) {
    close_modal("#config_classes_modal");
    var p = {classids: compute_classids()};
    if (event.data.parameters.then) {
      p.then = event.data.parameters.then;
    }
    event.data.callback(p);
    return false;
  });
}

// Pages that make no sense to switch to once everyone's checked in
var k_not_then_pages = ['kiosks/please-check-in.kiosk', 'kiosks/identify.kiosk',
                        'kiosks/photo-stand.kiosk'];

// "When all are in": stay, or switch this display to another page (the
// page's 'then' parameter; kiosks/please-check-in.kiosk does the switching)
function decorate_check_in_then(kiosk_div, parameters, callback) {
  var id = 'check-in-then-' + Math.floor(Math.random() * 100000);
  var row = $("<div class='kiosk-param-row kiosk-then-row'/>").appendTo(kiosk_div);
  row.append($("<label/>").attr('for', id).text('When all are in'));
  var select = $("<select/>").attr('id', id).appendTo(row);
  select.append($("<option value=''/>").text('Stay on this page'));
  var then = (parameters.then || '').replace(/\\/g, '/');
  var found = then == '';
  g_kiosk_page_choices.forEach(function(choice) {
    var full = choice.full.replace(/\\/g, '/');
    if (k_not_then_pages.indexOf(full) >= 0) {
      return;
    }
    found = found || full == then;
    select.append($("<option/>").val(full).text('Switch to ' + choice.brief));
  });
  if (!found) {
    select.append($("<option/>").val(then).text('Switch to ' + then));  // (a page since removed)
  }
  select.val(then);
  select.on('change', function() {
    var p = Object.assign({}, parameters);
    if (select.val()) {
      p.then = select.val();
    } else {
      delete p.then;
    }
    callback(p);
  });
  mobile_select(select);
}

g_kiosk_page_handlers['kiosks/please-check-in.kiosk'] = {
  // Parameters: {classids: [ classid, ... ], then: (a kiosk page, or none) }
  decorate: function(kiosk_div, parameters, callback) {
    decorate_please_check_in(kiosk_div, parameters, callback);
    decorate_check_in_then(kiosk_div, parameters, callback);
  }
};

//////////////////////////////////////////////////////////////////////////
// slideshow
//////////////////////////////////////////////////////////////////////////
// Configuration function for parameters of {title:, classids: [...]}
function decorate_slideshow(kiosk_div, parameters, callback) {
  $('<input type="button" class="btn btn-secondary btn-sm" value="Configure"/>')
    .on("click", /* selector */null, /* data: */{parameters: parameters, callback: callback},
        /* handler */ show_config_slideshow_modal)
    .appendTo(kiosk_div);

  add_classids_description(parameters, kiosk_div);
}

// Uses #config_classes_modal with extra #slideshow_div turned on.
function show_config_slideshow_modal(event) {
  console.log('event.data', event.data);
  var parameters = event.data.parameters;
  $("#slideshow_div").removeClass('hidden');
  $("#title_text").val(parameters.title);
  $("#slideshow_subdir").val(parameters.subdir || '');
  mobile_select_refresh($("#slideshow_subdir"));
  populate_classids(parameters);
  show_modal("#config_classes_modal", function(ev) {
    close_modal("#config_classes_modal");
    event.data.callback({title: $("#title_text").val(),
                         subdir: $("#slideshow_subdir").length ? $("#slideshow_subdir").val() : '',
                         classids: compute_classids()});
    return false;
  });
}

g_kiosk_page_handlers['kiosks/slideshow.kiosk'] = {
  // Parameters: {title: (string), subdir: (string), classids: [ classid, ... ] }
  decorate: function(kiosk_div, parameters, callback) {
    decorate_slideshow(kiosk_div, parameters, callback);
  }
};

//////////////////////////////////////////////////////////////////////////
// standings
//////////////////////////////////////////////////////////////////////////
function handle_standings_change(ev) {
  var val = Number.parseInt($(ev.target).val());  // NaN on failure
  if (Number.isInteger(val) && val >= 0 && val < g_standings_choices.length) {
    ev.data.callback(g_standings_choices[val].value);
  }
}

function is_current_standings_choice(choice, parameters) {
  if (parameters.hasOwnProperty('key')) {
    return choice.value.key == parameters.key;
  } else if (parameters.hasOwnProperty('classid')) {
    return choice.value.classid == parameters.classid;
  } else if (parameters.hasOwnProperty('rankid')) {
    return choice.valud.rankid == parameters.rankid;
  } else {
    return false;
  }
}

g_kiosk_page_handlers['kiosks/standings.kiosk'] = {
  decorate: function(kiosk_div, parameters, callback) {
    var select_id = "standings-select-" + Math.floor(Math.random() * 1000);
    var div = $("<div class='kiosk-param-row'/>").appendTo(kiosk_div);
    div.append("<label for='" + select_id + "'>Standings for</label>");
    var select = $("<select id='" + select_id + "'/>")
        .on("change",
            /* data: */{parameters: parameters, callback: callback},
            /* handler */ handle_standings_change);
    select.appendTo(div);
    var value = -1;
    // parameters = {catalog_entry: {name:, key:, presentation: } }
    for (var i = 0; i < g_standings_choices.length; ++i) {
      var entry = g_standings_choices[i];  // 
      var opt = $("<option/>").attr('value', i).text(entry.name);
      if (is_current_standings_choice(entry, parameters)) {
        value = i;
      }
      select.append(opt);
    }
    if (value >= 0) {
      select.val(value);
    }
    mobile_select(select);
  }
};

//////////////////////////////////////////////////////////////////////////
// award-presentations
//////////////////////////////////////////////////////////////////////////
g_kiosk_page_handlers['kiosks/award-presentations.kiosk'] = {
    // Parameters: { confetti: (bool) }
  decorate: function(kiosk_div, parameters, callback) {
    var k_id = 'k-' + Math.floor(Math.random() * 10000);
    if (!parameters.hasOwnProperty('confetti')) {
      parameters.confetti = true;
    }
    var row = $("<div class='kiosk-param-row'/>").appendTo(kiosk_div);
    $('<label for="' + k_id + '">Confetti</label>').appendTo(row);
    var checkbox = $("<input type='checkbox' class='flipswitch'/>")
      .attr('id', k_id)
      .prop('checked',  parameters.confetti)
      .on("change", /*selector*/null, /*data*/{parameters: parameters, callback: callback},
          /*handler*/function (ev) {
            var checked = $(ev.target).is(':checked');
            ev.data.callback({confetti: checked});
          })
      .appendTo(row);
    // Controls added after page load have to be turned into switches here
    flipswitch(checkbox);
    }
};

//////////////////////////////////////////////////////////////////////////
// live-camera
//////////////////////////////////////////////////////////////////////////
// The track cameras (Settings > Cameras), as last fetched: the cards are
// redrawn whenever a setting changes, and drawing the Camera choice from this
// at once keeps it from flashing up empty and unstyled while they're fetched.
var g_live_camera_list = null;

g_kiosk_page_handlers['kiosks/live-camera.kiosk'] = {
  // Parameters: { camera: (name) }.  One is always chosen: with none yet, the
  // first in the list is chosen and saved.
  decorate: function(kiosk_div, parameters, callback) {
    var select_id = "live-camera-select-" + Math.floor(Math.random() * 10000);
    var row = $("<div class='kiosk-param-row'/>").appendTo(kiosk_div);
    row.append($("<label/>").attr('for', select_id).text('Camera'));
    var select = $("<select/>").attr('id', select_id).appendTo(row);
    select.on("change", function() {
      callback({camera: select.val()});
    });
    // cameras: the list, or null when it hasn't been fetched yet (then just
    // the one chosen, if any, until it has)
    var fill = function(cameras) {
      select.empty().prop('disabled', cameras === null);
      if (cameras === null) {
        select.append($("<option/>").val(parameters.camera || '').text(parameters.camera || ''));
        return;
      }
      cameras.forEach(function(cam) {
        select.append($("<option/>").val(cam.name)
                      .text(cam.name + (cam.enabled ? '' : ' (off)')));
      });
      if (parameters.camera) {
        if (!cameras.some(function(cam) { return cam.name == parameters.camera; })) {
          // Chosen once, since removed: keep showing it
          select.append($("<option/>").val(parameters.camera)
                        .text(parameters.camera + ' (removed)'));
        }
        select.val(parameters.camera);
      } else if (cameras.length > 0) {
        callback({camera: cameras[0].name});
      } else {
        select.append($("<option value=''/>").text('No track cameras (Settings > Cameras)'))
          .prop('disabled', true);
      }
    };
    fill(g_live_camera_list);
    mobile_select(select);
    // Fetched every time, in case they've changed; redrawn only if they have
    $.ajax('action.php',
           {type: 'GET',
            data: {query: 'replay.cameras'},
            success: function(data) {
              var cameras = (data.cameras || []).map(function(cam) {
                return {name: cam.name, enabled: !!cam.enabled};
              });
              if (JSON.stringify(cameras) == JSON.stringify(g_live_camera_list)) {
                return;
              }
              g_live_camera_list = cameras;
              fill(cameras);
              mobile_select_refresh(select);
            }});
  }
};

//////////////////////////////////////////////////////////////////////////
// photo-stand: a station, managed from here
//////////////////////////////////////////////////////////////////////////

// The names of the cameras a kiosk has reported (Kiosk Dashboard only; the
// Scene Editor has no particular device in mind): every kiosk reports them
// (js/kiosk-poller.js), and so does a photo stand.
function kiosk_device_names(kiosk) {
  var names = ((kiosk && kiosk.devices) || []).slice();
  // (Not a replay display's: whether it's connected isn't reported reliably,
  // and Show replays on its page already says whether it plays them)
  ((kiosk && kiosk.stations) || []).filter(function(station) {
    return station.kind == 'camera' || station.kind == 'stand';
  }).forEach(function(station) {
    (station.devices || []).forEach(function(name) {
      if (names.indexOf(name) < 0) {
        names.push(name);
      }
    });
  });
  return names;
}

// A labelled <select> in its own row; on change, callback(value)
function station_select(kiosk_div, label, choices, value, callback) {
  var id = "station-select-" + Math.floor(Math.random() * 100000);
  var row = $("<div class='kiosk-param-row'/>").appendTo(kiosk_div);
  row.append($("<label/>").attr('for', id).text(label));
  var select = $("<select/>").attr('id', id).appendTo(row);
  choices.forEach(function(choice) {
    select.append($("<option/>").val(choice.value).text(choice.text));
  });
  select.val(value);
  select.on('change', function() { callback(select.val()); });
  mobile_select(select);
}

// Which of the kiosk's cameras to use, by name
function station_device_select(kiosk_div, parameters, callback, kiosk) {
  var names = kiosk_device_names(kiosk);
  if (parameters.device && names.indexOf(parameters.device) < 0) {
    names.push(parameters.device);  // Chosen before; not reported now
  }
  station_select(kiosk_div, 'Uses camera',
                 [{value: '', text: 'Its first camera'}].concat(
                   names.map(function(n) { return {value: n, text: n}; })),
                 parameters.device || '',
                 function(value) { callback(Object.assign({}, parameters, {device: value})); });
}

// A kiosk's station status lines (from its check-ins); see kiosk-dashboard.js
function station_status_lines(kiosk_div, kiosk) {
  ((kiosk && kiosk.stations) || []).forEach(function(station) {
    $("<p class='station-status'/>")
      .append($("<span class='status-dot'/>").addClass(station.connected ? 'on' : 'off'))
      .append(document.createTextNode(
        (station.kind == 'camera' ? station.name + ' camera: '
         : 'Photo stand: ')
          + (station.connected ? station.status : 'not connected')))
      .appendTo(kiosk_div);
  });
}

g_kiosk_page_handlers['kiosks/photo-stand.kiosk'] = {
  // Parameters: { repo: 'head' | 'car', when: 'now' | 'countdown' | 'space',
  //               checkin, autocrop, speak: (bool), device: (camera, by name) }
  decorate: function(kiosk_div, parameters, callback, kiosk) {
    var set = function(key, value) {
      var p = Object.assign({}, parameters);
      p[key] = value;
      callback(p);
    };
    station_select(kiosk_div, 'Photos of',
                   [{value: 'head', text: 'Racers'}, {value: 'car', text: 'Cars'}],
                   parameters.repo || 'head', function(v) { set('repo', v); });
    station_select(kiosk_div, 'Take the photo',
                   [{value: 'now', text: 'As soon as a barcode is scanned'},
                    {value: 'countdown', text: '3 seconds after scanning'},
                    {value: 'space', text: 'With the Space bar, then scan'}],
                   parameters.when || 'now', function(v) { set('when', v); });
    [['checkin', 'Check in each racer scanned', false],
     ['autocrop', 'Crop racer photos to the face', false],
     ['speak', 'Say what happened, out loud', true]].forEach(function(item) {
      var key = item[0];
      var on = typeof parameters[key] == 'boolean' ? parameters[key] : item[2];
      $("<div class='kiosk-param-row'/>")
        .append($("<label/>")
                .append($("<input type='checkbox'/>").prop('checked', on)
                        .on('change', function() { set(key, this.checked); }))
                .append(document.createTextNode(' ' + item[1])))
        .appendTo(kiosk_div);
    });
    if (kiosk) {
      station_device_select(kiosk_div, parameters, callback, kiosk);
    }
  }
};
