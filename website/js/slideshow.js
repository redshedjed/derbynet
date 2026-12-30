// The space kept around the photos: 3% of the screen height
var k_slide_pad = Math.max(12, Math.round(0.03 * $(window).height()));

// The photos' sizes aren't known until they load, so that's when a slide is
// laid out (and again when it comes on screen, since a hidden slide's name
// strip has no height to measure).
//
// A slide with just one photo (a slide-folder picture, or a racer with no car
// photo) shows it as large as fits, centered.  A racer with both photos gets
// the scout's photo large and up on the left, overlapping the car photo,
// which sits lower, on the right.
function layout_slide(slide) {
  var main = slide.find('img.mainphoto').get(0);
  var inset = slide.find('img.inset_photo').get(0);
  if (!photo_ready(main) || (inset && !photo_ready(inset))) {
    return;  // The other photo's onload will do it
  }
  var bg = $("#photo-background");
  var subtitle = slide.find("p.subtitle");
  // Room for the photos: the screen less the padding on each side, and less
  // the strip at the bottom for the racer's name when there is one
  var strip = 0;
  if (subtitle.length > 0) {
    strip = slide.is(':visible')
        ? subtitle.outerHeight() + 2 * k_slide_pad
        : 0.14 * $(window).height();  // A guess, until it's shown
  }
  var avail_w = bg.width() - 2 * k_slide_pad;
  var avail_h = bg.height() - 2 * k_slide_pad - strip;

  if (!inset) {
    var size = fit_size(main, avail_w, avail_h);
    $(main).css({position: 'absolute',
                 width: size.w, height: size.h,
                 left: k_slide_pad + (avail_w - size.w) / 2,
                 top: k_slide_pad + (avail_h - size.h) / 2});
    return;
  }

  // The scout: most of the height, at the top, and no more than about half
  // the width
  var scout = fit_size(inset, 0.48 * avail_w, 0.86 * avail_h);
  // The car: lower and to the right, its bottom below the scout's
  var car = fit_size(main, 0.66 * avail_w, 0.70 * avail_h);
  // How far the scout's photo comes in over the car's
  var overlap = Math.min(0.22 * scout.w, 0.2 * car.w);
  var total_w = scout.w + car.w - overlap;
  var left = k_slide_pad + Math.max(0, (avail_w - total_w) / 2);
  // The pair, centered up and down: the scout's top to the car's bottom,
  // with the car's bottom 12% of the height below the scout's
  var drop = 0.12 * avail_h;
  var total_h = Math.max(scout.h + drop, car.h);
  var top = k_slide_pad + Math.max(0, (avail_h - total_h) / 2);
  $(inset).css({width: scout.w, height: scout.h,
                left: left, top: top});
  $(main).css({position: 'absolute',
               width: car.w, height: car.h,
               left: left + scout.w - overlap,
               top: top + total_h - car.h});
}

function photo_ready(img) {
  return img && img.complete && (img.naturalWidth || 0) > 0;
}

// The largest size for img that fits in max_w x max_h (small photos are
// enlarged, too)
function fit_size(img, max_w, max_h) {
  var scale = Math.min(max_w / img.naturalWidth, max_h / img.naturalHeight);
  return {w: Math.round(img.naturalWidth * scale),
          h: Math.round(img.naturalHeight * scale)};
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
    layout_slide($("#photo-background div.current"));

    var next = $("<div class='next'></div>").appendTo("#photo-background")
        .append($("<img class='mainphoto kiosk-photo'/>")
                .attr('src', response['photo'])
                .on('load', function() { layout_slide(next); }));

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
      next.append($('<img class="inset_photo kiosk-photo"/>')
                  .on('load', function() { layout_slide(next); })
                  .attr('src', response['inset']));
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
