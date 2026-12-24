// The space kept around the photos: 3% of the screen height
var k_slide_pad = Math.max(12, Math.round(0.03 * $(window).height()));

// We don't know the actual rendered size of the main photo until after it's
// loaded, so that's when we can calculate how much margin to apply to the main
// photo so it's vertically centered.  (If the image is taller than its
// container, margin can be zero and the image will be scaled down to fit.)
function mainphoto_onload(img) {
  var bg = $("#photo-background");
  // Room for the photo: the screen less the padding on each side, and less a
  // strip at the bottom for the racer's name when there is one
  var has_subtitle = $(img).siblings("p.subtitle").length > 0;
  var avail_w = bg.width() - 2 * k_slide_pad;
  var avail_h = bg.height() - 2 * k_slide_pad
      - (has_subtitle ? 0.14 * $(window).height() : 0);
  var nat_w = img.naturalWidth || img.width;
  var nat_h = img.naturalHeight || img.height;
  // The shown size: as large as fits (small photos are enlarged, too)
  var scale = Math.min(avail_w / nat_w, avail_h / nat_h);
  var height = Math.round(nat_h * scale);
  $(img).css({'height': height,
              'width': 'auto',
              'max-width': avail_w,
              'margin-top': k_slide_pad + Math.max(0, (avail_h - height) / 2)});
}


(function() {
  var current_racer_id = 0;
  // This cache breaker value is for the title slide image.  We want that image
  // to be cached for the duration of the slideshow.  Reloading the slideshow
  // will pick up any changes to the title slide image.
  var cachebreaker = Date.now();
  // g_kiosk_parameters is set in slideshow.php
  var kiosk_parameters = g_kiosk_parameters;

  try {
    KioskPoller.param_callback = function(parameters) {
      if (parameters != null) {
        kiosk_parameters = parameters;
      }
    };
  } catch (e) {
    // If not in a kiosk, then KioskPoller will be undefined.
  }

  var next_query = {'mode': 'slide',
                    'file': ''};

  // response: {'photo', 'inset', 'name', 'carname', 'carnumber', 'next'}
  function refresh_page(response) {
    next_query = response.next;

    // There's always a div.next, which is hidden; we populate it with images
    // for the next racer.  When the next racer becomes current, the old
    // div.current gets removed, div.next becomes div.current, and we create a
    // new div.next.
    $("#photo-background div.current").remove();
    $("#photo-background div.next").removeClass("next").addClass("current");

    var next = $("<div class='next'></div>").appendTo("#photo-background")
        .append($("<img class='mainphoto kiosk-photo'/>")
                .attr('src', response['photo'])
                .on('load', function() { mainphoto_onload(this); }));

    if (response.hasOwnProperty('name')) {
      var subtitle = $("<p class='subtitle'/>").text(response['name']).appendTo(next);
      if (response.hasOwnProperty('carnumber')) {
        subtitle.prepend(': ')
                .prepend($("<span class='carno'/>").text(response['carnumber']));
      }
      if (response.hasOwnProperty('carname')) {
        subtitle.append("<br/>")
                .append($("<i/>").text(response['carname']));
      }
    }

    if (response.hasOwnProperty('inset')) {
      next.append($('<img class="inset_photo kiosk-photo"/>').attr('src', response['inset']));
    }

    if (response.hasOwnProperty('title') && kiosk_parameters.title) {
      $('<p class="maintitle"></p>').text(kiosk_parameters.title).appendTo(next);
    }
  }

  // The title slide (a generic picture, unless the slides folder has its own)
  // is skipped: the show starts on the first photo and goes round and round.
  // It's shown only when there's nothing else to show.
  var shown_since_title = false;

  // on_shown, if given, is called once the next slide is in place
  function slide_poll(on_shown) {
    next_query.query = 'slide.next';
    if (kiosk_parameters.subdir) {
      next_query.subdir = kiosk_parameters.subdir;
    }
    var classids = kiosk_parameters.classids;
    if (classids) {
      next_query.classids = classids.join(',');
    }
    $.ajax('action.php',
           {type: 'GET',
            data: next_query,
            success: function(data) {
              console.log('slideshow next', data);
              var photo = data.hasOwnProperty('photo') ? data.photo
                  : {'photo': 'slide.php/title',
                     'title': true,
                     'next': {'mode': 'slide', 'file': ''}};
              if (photo.title && shown_since_title) {
                // Back to the start: skip the title, go on to the first photo
                shown_since_title = false;
                next_query = photo.next;
                slide_poll(on_shown);
                return;
              }
              if (!photo.title) {
                shown_since_title = true;
              }
              refresh_page(photo);
              if (on_shown) {
                on_shown();
              }
            }
           }
          );
  }

  $(document).ready(function() {
    $("#photo-background").height($("#photo-background").height() -
                                  $("#photo-background").position().top);

    // Straight to the first photo: fetch it, then the one after (which loads,
    // hidden, while the first shows)
    slide_poll(function() { slide_poll(); });

    setInterval(slide_poll, 10000);
  });
}());
