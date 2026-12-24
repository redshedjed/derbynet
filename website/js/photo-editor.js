'use strict';

// The photo window: the same for a racer or car photo wherever it's tapped --
// Race Check-In, Mobile Check-In and the Photos page.
//
//   With a photo: the photo, with a dashed line around the part that's shown.
//     Drag across it to crop it differently, then Save; or turn it, or Replace
//     it (or Delete it, on the Photos page).
//   With no photo (or Replace): the camera, framed to the photo's shape, with
//     Take Photo.  Upload a Photo (or drop one on the window) is there too.
//     With no camera the page can use (a phone on http, say), Take Photo opens
//     the phone's camera app instead.
//
//   PhotoEditor.open({
//     repo: 'head' or 'car',
//     photo: base name of the current photo, or null,
//     racerid: whose photo it is (needed for Replace; null for a loose photo),
//     title: 'Racer photo: Jo Smith',
//     file_name: 'Smith-Jo',          // for a new photo, without .jpg
//     start: 'capture',               // open on the camera even with a photo
//     can_delete: true,               // offer Delete (the Photos page)
//     can_remove: true,               // offer Remove: off the racer, kept on
//                                     //   the Photos page (Check-In pages)
//     on_removed: function() {},
//     check_in: function() {...},     // offer Take Photo & Check In
//     on_uploaded: function(data) {}, // a new photo: photo.upload's reply
//     on_deleted: function() {},
//     on_open: function() {}, on_close: function() {},
//   });
//
// Crops and turns update every <img> on the page showing that photo.
// Assumes jQuery, jquery.Jcrop, camera-source.js, photo-frame.js, and
// g_photo_aspects ({head: w/h, car: w/h}); css/photo-editor.css.

var PhotoEditor = (function() {
  let sheet = null;
  let opts = null;
  let camera = null;
  let overlay = null;
  let jcrop = null;
  let selection = null;   // The box drawn, in work-image pixels
  let work_size = null;   // {w, h}: the work image's own size
  let crop_box = null;    // Where it's cropped now, as fractions; null if not known
  let busy = false;

  function aspect() {
    return (typeof g_photo_aspects != 'undefined' && g_photo_aspects[opts.repo]) || 0;
  }

  // Phones and tablets: a camera app to fall back on
  function touch_device() {
    return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  }

  // The base name of the photo an <img> src shows, or null for a stand-in
  // picture (or a photo from outside the photo folders).
  function basename_from_url(url) {
    let m = /photo\.php\/(?:head|car)\/file\/[^\/]+\/([^\/]+)\//.exec(url || '');
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : null;
  }

  // Shows the new picture in every <img> on the page showing this photo
  function refresh_images(repo, basename, breaker) {
    let names = [encodeURIComponent(basename), encodeURIComponent(basename).replace(/%20/g, '+')];
    $('img').each(function() {
      let src = $(this).attr('src') || '';
      if (src.indexOf('photo.php/' + repo + '/file/') < 0) return;
      if (!names.some(function(n) { return src.indexOf('/' + n + '/') >= 0; })) return;
      // (Only there to make the browser fetch it again, so made unique)
      $(this).attr('src', src.substr(0, src.lastIndexOf('/') + 1) + breaker + '-' + Date.now());
    });
  }

  function build() {
    if (sheet) return;
    sheet = $(
      "<div class='photo-editor hidden' role='dialog' aria-modal='true'>"
      + "<div class='pe-panel'>"
      + " <div class='pe-head'><h2 class='pe-title'></h2>"
      + "  <button type='button' class='pe-close' aria-label='Close'>&times;</button></div>"
      + " <div class='pe-body'>"
      + "  <div class='pe-edit'><div class='pe-work'></div></div>"
      + "  <div class='pe-capture'>"
      + "   <div class='pe-preview'><video autoplay muted playsinline disablepictureinpicture></video></div>"
      + "   <div class='pe-no-camera hidden'></div>"
      + "  </div>"
      + "  <div class='pe-drop-note'>Drop the photo to upload it</div>"
      + " </div>"
      + " <div class='pe-hint'></div>"
      + " <div class='pe-message hidden' role='alert'></div>"
      + " <div class='pe-foot'>"
      + "  <div class='pe-side'>"
      + "   <button type='button' class='btn btn-secondary pe-rotate-left' title='Turn left' aria-label='Turn left'>&#x21BA;</button>"
      + "   <button type='button' class='btn btn-secondary pe-rotate-right' title='Turn right' aria-label='Turn right'>&#x21BB;</button>"
      + "   <button type='button' class='btn btn-secondary pe-replace'>Replace</button>"
      + "   <button type='button' class='btn btn-danger pe-delete'>Delete</button>"
      + "   <button type='button' class='btn btn-danger pe-remove'>Remove</button>"
      + "   <select class='pe-camera-picker' aria-label='Camera'></select>"
      + "   <button type='button' class='btn btn-secondary pe-upload'>Upload a Photo</button>"
      + "  </div>"
      + "  <div class='pe-main'>"
      + "   <button type='button' class='btn btn-secondary pe-cancel'>Cancel</button>"
      + "   <button type='button' class='btn btn-secondary pe-take-check-in'>Take Photo &amp; Check In</button>"
      + "   <button type='button' class='btn pe-take'>Take Photo</button>"
      + "   <button type='button' class='btn pe-done'>Done</button>"
      + "  </div>"
      + " </div>"
      + "</div>"
      + "<input type='file' class='pe-file hidden' accept='image/*'/>"
      + "<input type='file' class='pe-camera-app hidden' accept='image/*' capture='environment'/>"
      + "</div>").appendTo('body');

    let video = sheet.find('video')[0];
    camera = new CameraSource({
      video: video,
      picker: sheet.find('.pe-camera-picker'),
      remember_as: 'photo-editor',
      // The camera's best resolution.  (Asking for a height as well makes
      // some browsers offer a portrait 1080x1920.)
      constraints: () => ({width: {ideal: 3840}}),
      on_stream: () => { sheet.find('.pe-no-camera').addClass('hidden'); show_capture_buttons(); },
      on_trouble: (message) => {
        sheet.find('.pe-no-camera').empty().append(message).removeClass('hidden');
        show_capture_buttons();
      },
    });
    overlay = new PhotoFrameOverlay(video);

    sheet.find('.pe-close').on('click', close);
    // Cancel; or, on the camera for a photo that's there, Back to it
    sheet.find('.pe-cancel').on('click', function() {
      if (sheet.hasClass('capturing') && opts && opts.photo) {
        show_edit();
      } else {
        close();
      }
    });
    sheet.find('.pe-done').on('click', on_done);
    sheet.find('.pe-rotate-left').on('click', function() { rotate(90); });
    sheet.find('.pe-rotate-right').on('click', function() { rotate(-90); });
    sheet.find('.pe-replace').on('click', function() { show_capture(); });
    sheet.find('.pe-delete').on('click', on_delete);
    sheet.find('.pe-remove').on('click', on_remove);
    sheet.find('.pe-take').on('click', function() { on_take(false); });
    sheet.find('.pe-take-check-in').on('click', function() { on_take(true); });
    sheet.find('.pe-upload').on('click', function() { sheet.find('.pe-file').val('').trigger('click'); });
    sheet.find('.pe-file, .pe-camera-app').on('change', function() {
      let file = this.files && this.files[0];
      if (file) upload_file(file);
    });
    // Escape closes; a click outside the panel doesn't (too easy by accident)
    $(document).on('keydown', function(event) {
      if (event.key == 'Escape' && is_open()) close();
    });
    // A picture file dropped anywhere on the window is uploaded
    sheet.on('dragover', function(event) {
      if (!opts || !opts.racerid) return;
      event.preventDefault();
      sheet.addClass('dragging');
    });
    sheet.on('dragleave drop', function() { sheet.removeClass('dragging'); });
    sheet.on('drop', function(event) {
      if (!opts || !opts.racerid) return;
      event.preventDefault();
      let files = event.originalEvent.dataTransfer && event.originalEvent.dataTransfer.files;
      if (files && files.length) upload_file(files[0]);
    });
  }

  function is_open() {
    return !!sheet && !sheet.hasClass('hidden');
  }

  function open(o) {
    build();
    if (is_open()) close();
    opts = o;
    busy = false;
    sheet.find('.pe-title').text(o.title || (o.repo == 'car' ? 'Car photo' : 'Racer photo'));
    message('');
    sheet.removeClass('hidden');
    $('body').addClass('photo-editor-open');
    if (opts.on_open) opts.on_open();
    if (opts.photo && opts.start != 'capture') {
      show_edit();
    } else {
      show_capture();
    }
  }

  function close() {
    if (!sheet) return;
    stop_camera();
    drop_jcrop();
    sheet.addClass('hidden');
    $('body').removeClass('photo-editor-open');
    let o = opts;
    opts = null;
    if (o && o.on_close) o.on_close();
  }

  function message(text) {
    sheet.find('.pe-message').text(text).toggleClass('hidden', !text);
  }

  function set_busy(b, text) {
    busy = b;
    sheet.find('.pe-foot button').prop('disabled', b);
    sheet.toggleClass('busy', b);
    if (b && text) message(text);
  }

  // Which footer buttons show, for the view
  function buttons(names) {
    sheet.find('.pe-foot button, .pe-foot select').addClass('hidden');
    names.forEach(function(n) { sheet.find('.pe-' + n).removeClass('hidden'); });
  }

  // ---------------------------- Cropping ----------------------------

  function drop_jcrop() {
    if (jcrop) {
      jcrop.destroy();
      jcrop = null;
    }
    selection = null;
  }

  function show_edit() {
    stop_camera();
    sheet.removeClass('capturing').addClass('editing');
    drop_jcrop();
    crop_box = undefined;
    let side = ['rotate-left', 'rotate-right'];
    if (opts.racerid) side.push('replace');
    if (opts.can_delete) side.push('delete');
    if (opts.can_remove && opts.racerid) side.push('remove');
    buttons(side.concat(['cancel', 'done']));
    update_done();
    sheet.find('.pe-hint').text('The dashed line shows the part of the photo that\'s shown. '
                                + 'Drag across the photo to change it.');

    let basename = opts.photo, repo = opts.repo;
    let work = sheet.find('.pe-work').empty();
    let img = $('<img alt=""/>')
        .attr('src', 'photo.php/' + repo + '/file/work/' + encodeURIComponent(basename) + '/' + Date.now());
    img.on('load', function() {
      img.off('load');
      if (!opts || opts.photo != basename) return;
      work_size = {w: this.naturalWidth, h: this.naturalHeight};
      let area = sheet.find('.pe-body');
      img.Jcrop({
        boxWidth: Math.max(area.width() - 8, 100),
        boxHeight: Math.max(area.height() - 8, 100),
        onSelect: on_select,
        onChange: on_select,
        onRelease: function() { selection = null; update_done(); },
      }, function() { jcrop = this; draw_crop_box(); });
    });
    img.on('error', function() { message("Couldn't load the photo."); });
    work.append(img);

    // Where it's cropped now.  A photo nobody has cropped is cropped to its
    // shape first, so its thumbnails change too.
    $.ajax('action.php',
           {type: 'POST', own_failures: true,
            data: {action: 'photo.crop-box', repo: repo, image_name: basename},
            success: function(data) {
              if (!opts || opts.photo != basename) return;
              crop_box = (data && data.crop) || null;
              draw_crop_box();
              if (data && data.hasOwnProperty('cache-breaker')) {
                refresh_images(repo, basename, data['cache-breaker']);
              }
            }});
  }

  function draw_crop_box() {
    let holder = sheet.find('.pe-work .jcrop-holder');
    holder.find('.current-crop').remove();
    let b = crop_box;
    if (!b || holder.length == 0) return;
    $("<div class='current-crop'></div>")
      .css({left: (100 * b.left) + '%', top: (100 * b.top) + '%',
            width: (100 * (b.right - b.left)) + '%', height: (100 * (b.bottom - b.top)) + '%'})
      .appendTo(holder);
  }

  function on_select(c) {
    selection = (c.w > 4 && c.h > 4) ? c : null;
    update_done();
  }

  function update_done() {
    sheet.find('.pe-done').text(selection ? 'Save' : 'Done');
  }

  function on_done() {
    if (busy) return;
    if (!selection) {
      close();
      return;
    }
    let basename = opts.photo, repo = opts.repo, c = selection;
    set_busy(true, 'Saving…');
    $.ajax('action.php',
           {type: 'POST', own_failures: true,
            data: {action: 'photo.crop', repo: repo, image_name: basename,
                   left: c.x, top: c.y, right: c.x2, bottom: c.y2,
                   original_width: work_size.w, original_height: work_size.h},
            success: function(data) {
              set_busy(false);
              if (!ok(data)) return;
              refresh_images(repo, basename, data['cache-breaker']);
              close();
            },
            error: function() { set_busy(false); message("Couldn't reach the server; the crop wasn't saved."); }});
  }

  function rotate(angle) {
    if (busy) return;
    let basename = opts.photo, repo = opts.repo;
    set_busy(true, 'Turning…');
    $.ajax('action.php',
           {type: 'POST', own_failures: true,
            data: {action: 'photo.rotate', repo: repo, image_name: basename, rotation: angle},
            success: function(data) {
              set_busy(false);
              if (!ok(data)) return;
              message('');
              refresh_images(repo, basename, data['cache-breaker']);
              if (opts && opts.photo == basename) show_edit();
            },
            error: function() { set_busy(false); message("Couldn't reach the server."); }});
  }

  function on_delete() {
    if (busy || !confirm('Delete this photo?  This can\'t be undone.')) return;
    let o = opts;
    set_busy(true, 'Deleting…');
    $.ajax('action.php',
           {type: 'POST', own_failures: true,
            data: {action: 'photo.delete', repo: o.repo, photo: o.photo},
            success: function(data) {
              set_busy(false);
              if (!ok(data)) return;
              close();
              if (o.on_deleted) o.on_deleted();
            },
            error: function() { set_busy(false); message("Couldn't reach the server."); }});
  }

  // Takes the photo off the racer.  The photo stays on the Photos page
  // (Delete Photos there clears the ones nobody has).
  function on_remove() {
    if (busy || !confirm('Remove this photo from ' + (opts.racer_name || 'the racer') + '?'
                         + '  (It stays on the Photos page.)')) return;
    let o = opts;
    set_busy(true, 'Removing…');
    $.ajax('action.php',
           {type: 'POST', own_failures: true,
            data: {action: 'photo.assign', repo: o.repo, racer: o.racerid, photo: ''},
            success: function(data) {
              set_busy(false);
              if (!ok(data)) return;
              close();
              if (o.on_removed) o.on_removed();
            },
            error: function() { set_busy(false); message("Couldn't reach the server."); }});
  }

  // A reply's outcome; shows the problem if it failed
  function ok(data) {
    if (data && data.outcome && data.outcome.summary == 'success') return true;
    let code = data && data.outcome && data.outcome.code;
    message(code == 'notauthorized'
            ? 'Not allowed: log in as someone who can change photos.'
            : ((data && data.outcome && data.outcome.description) || 'That didn\'t work.'));
    return false;
  }

  // ---------------------------- Taking a photo ----------------------------

  function show_capture() {
    drop_jcrop();
    sheet.removeClass('editing').addClass('capturing');
    sheet.find('.pe-no-camera').addClass('hidden');
    sheet.find('.pe-hint').text(opts.racerid
                                ? (touch_device() ? 'Line the shot up in the frame.'
                                   : 'Line the shot up in the frame, or drop a photo here.')
                                : '');
    show_capture_buttons();
    if (CameraSource.available()) {
      camera.start();
      overlay.show(opts.repo, aspect());
    } else {
      sheet.find('.pe-no-camera').empty()
        .append(touch_device()
                ? $('<p/>').text("Take Photo opens the phone's camera.")
                : CameraSource.unavailable_message())
        .removeClass('hidden');
    }
  }

  function have_camera() {
    return CameraSource.available() && camera && !!camera.stream();
  }

  function show_capture_buttons() {
    if (!opts || !sheet.hasClass('capturing')) return;
    let names = ['upload', 'cancel'];
    // With no camera here, a phone can still use its camera app
    let can_take = have_camera() || touch_device();
    if (have_camera()) names.push('camera-picker');
    if (can_take) {
      names.push('take');
      if (opts.check_in) names.push('take-check-in');
    }
    buttons(names);
    // Without a way to take one, Upload is the main button
    sheet.find('.pe-upload').toggleClass('btn-secondary', can_take);
    sheet.find('.pe-cancel').text(opts.photo ? 'Back' : 'Cancel');
  }

  function stop_camera() {
    if (camera) camera.stop();
    if (overlay) overlay.hide();
  }

  function on_take(and_check_in) {
    if (busy) return;
    if (!have_camera()) {
      // The phone's own camera app
      g_check_in_after_upload = and_check_in;
      sheet.find('.pe-camera-app').val('').trigger('click');
      return;
    }
    let o = opts;
    let capture = capture_still(sheet.find('video')[0], aspect());
    sheet.addClass('flash');
    setTimeout(function() { sheet.removeClass('flash'); }, 250);
    capture.then(function(blob) {
      // Already framed: nothing more to do but send it
      upload(blob, o, and_check_in, false);
    }, function(err) { message(err.message); });
  }

  var g_check_in_after_upload = false;

  // A picture file, from Upload, a drop, or the phone's camera app: turned
  // upright and made a sensible size, sent, then shown for cropping.
  function upload_file(file) {
    let o = opts;
    let and_check_in = g_check_in_after_upload;
    g_check_in_after_upload = false;
    set_busy(true, 'Reading the photo…');
    decode_photo_file(file).then(function(bitmap) {
      let shrink = Math.min(1, k_max_photo_edge / Math.max(bitmap.width, bitmap.height));
      let canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * shrink);
      canvas.height = Math.round(bitmap.height * shrink);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      return canvas_to_jpeg(canvas);
    }).then(function(blob) {
      set_busy(false);
      upload(blob, o, and_check_in, true);
    }, function(err) {
      set_busy(false);
      message("Couldn't read that photo: " + err.message);
    });
  }

  // then_crop: show the new photo for cropping, rather than closing
  function upload(blob, o, and_check_in, then_crop) {
    if (opts !== o) return;  // closed meanwhile
    let form = new FormData();
    form.append('action', 'photo.upload');
    form.append('repo', o.repo);
    if (o.racerid) {
      form.append('racerid', o.racerid);
    } else {
      form.append('barcode', 'PWDuploadonly');
    }
    form.append('photo', blob, (o.file_name || 'photo').replace(/[^-a-zA-Z0-9 .]+/g, '_') + '.jpg');
    set_busy(true, 'Sending the photo…');
    $.ajax('action.php',
           {type: 'POST', own_failures: true, data: form, contentType: false, processData: false,
            success: function(data) {
              set_busy(false);
              if (opts !== o) return;
              if (!ok(data)) return;
              message('');
              if (and_check_in && o.check_in) o.check_in();
              if (o.on_uploaded) o.on_uploaded(data);
              o.photo = data.uploaded;
              if (then_crop && data.uploaded) {
                show_edit();
              } else {
                close();
              }
            },
            error: function() { set_busy(false); message("Couldn't reach the server; the photo wasn't sent."); }});
  }

  return {open: open, close: close, is_open: is_open,
          basename_from_url: basename_from_url, refresh_images: refresh_images};
})();
