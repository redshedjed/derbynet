'use strict';

// Racer and car photos on Race Check-In: tapping one opens the photo window
// (js/photo-editor.js), on the photo if there is one, otherwise on the camera.

// start: 'capture' to open on the camera even if there's a photo (a barcode
// scan set to take photos)
function show_photo_modal(racerid, repo, start) {
  var firstname = $('#firstname-' + racerid).text();
  var lastname = $('#lastname-' + racerid).text();
  var img = $("#photo-" + racerid + " img[data-repo='" + repo + "']");
  var passed = $("#passed-" + racerid);
  PhotoEditor.open({
    repo: repo,
    racerid: racerid,
    photo: PhotoEditor.basename_from_url(img.attr('src')),
    start: start,
    title: (repo == 'head' ? 'Racer photo: ' : 'Car photo: ') + firstname + ' ' + lastname,
    file_name: lastname + '-' + firstname,
    racer_name: firstname + ' ' + lastname,
    can_remove: true,
    on_removed: function() {
      img.attr('src', repo == 'head' ? 'img/photo-headshot.png' : 'img/photo-car.png');
    },
    check_in: passed.prop('checked') ? null : function() {
      passed.prop('checked', true);
      passed.trigger('change', true);
      $.ajax(g_action_url,
             {type: 'POST',
              data: {action: 'racer.pass', racer: racerid, value: 1}});
    },
    on_uploaded: function(data) {
      if (data.hasOwnProperty('photo-url')) {
        img.attr('src', data['photo-url']);
      }
    },
  });
}

function show_racer_photo_modal(racerid) {
  show_photo_modal(racerid, 'head');
}
function show_car_photo_modal(racerid) {
  show_photo_modal(racerid, 'car');
}
