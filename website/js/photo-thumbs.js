// Approximate structure for the photo-thumbs page:
//
// <body>
//   (refresh button)
//   <div body-wrapper>
//      <div thumblist>
//        <ul>
//           <li>...   -- has without-photo class if accepting new photos
//        </ul>
//      </div>
//
//      <div photothumbs>
//         <div thumbnail>
//            <a>
//               <img unassigned-photo />
//            </a>...
//         </div>
//      </div>
//   </div>
// </body>

function scroll_to_racerid(racerid) {
  var thumblist = $(".thumblist");
  var racer = $("li[data-racer-id=" + racerid + "]");
  $(".thumblist").animate({scrollTop: thumblist.scrollTop() +
                           racer.offset().top - thumblist.offset().top},
                          250);
  racer.addClass('highlight');
  setTimeout(function() {
    racer.removeClass('highlight');
  }, 250);
  setTimeout(function() {
    racer.addClass('highlight');
  }, 500);
  setTimeout(function() {
    racer.removeClass('highlight');
  }, 750);
}

// draggable and droppable elements with scope: "assign" are for
// dragging unassigned photos to racers who are still without a photo.
//
// scope: "undo" is for removing a photo assignment, by dragging from
// the list element back to the photothumbs div.

// When a list item loses its photo, make it assignable again, i.e.,
// able to receive new photo assignments.
// target is a jquery for the list item(s).
function make_assignable(target) {
  target.droppable({
	scope: "assign",
	hoverClass: "droppableHover",
	drop: function(event, ui) {
	  var photo_base_name = ui.draggable.attr("data-image-filename");
	  var racer_id = $(this).attr("data-racer-id");

	  changeRacerPhotoAjax(racer_id, photo_base_name);

	  ui.draggable.closest(".thumbnail").addClass("hidden");
	  $(this).prepend('<img class="assigned"' +
					  ' data-image-filename="' + photo_base_name + '"' +
                      ' onclick="showPhotoCropModal(this, ' + 
                                                    '\'' + g_photo_repo_name + '\', ' +
                                                    '\'' + photo_base_name + '\', 0)"' +
                      // RENDER_LISTVIEW (comment for code search)
					  ' src="photo.php/' + g_photo_repo_name + '/file/200x200/' +
					  encodeURIComponent(photo_base_name) + '/' +
                      'q' + Date.now() + '"/>'); 
	  make_discardable($(this).find(".assigned"));
	  // Once dropped, make no longer droppable!
	  $(this).droppable("destroy");
	}
  });
}

// Apply to img's when they are bound to a racer, changing them to 'undo' scope
// draggables.
function make_discardable(target) {
  target.draggable({
	revert: 'invalid',
	scope: 'undo',

	helper: 'clone',
	appendTo: 'body',
	zIndex: 1000,  // over the list of racers, highlighted or not
	opacity: 0.5,
  });
}

// target is a jquery for photo img's; allows them to be dragged to list items.
function make_draggable_photo(target) {
  target.draggable({
	helper: 'clone',
	appendTo: 'body',
    // This used to be true, but apparently no longer:
    //
	// When using helper: clone, the clone's top left corner
	// appears to be what controls selection of the droppable
	// target, and I don't see any way to change it to use the
	// mouse cursor instead.  If you can't beat 'em, join 'em:
	// use cursorAt to force the clone's top to match the
	// cursor.  (For picking from the list of racers, we don't
	// care so much about horizontal position.)

	// TODO: Don't know why only top has effect here.
    //	cursorAt: { top: 0, left: 20 },

	zIndex: 1000,  // over the list of racers, highlighted or not
	opacity: 0.5,
	revert: 'invalid',
	scope: "assign",
  });
}

$(function() {
  make_assignable($(".without-photo"));
  make_draggable_photo($(".unassigned-photo"));

  $(".photothumbs").droppable({
	hoverClass: 'droppableHover',
	scope: 'undo',
	drop: function(event, ui) {
	  // ui.draggable will be the assigned <img> itself
	  var image_filename = ui.draggable.attr("data-image-filename");

	  var list_item = ui.draggable.closest("li");
	  list_item.addClass("without-photo");
	  make_assignable(list_item);

	  ui.draggable.remove();
	  var hidden_thumbnail = $("img[data-image-filename='" + image_filename + "']").closest(".thumbnail");
	  hidden_thumbnail.removeClass("hidden");
	  // A previous drag may have added a style property with
	  // top and left values that will leave the image out of
	  // place; we need to clear them.
	  hidden_thumbnail.find("img")
		.css("top", "")
		.css("left", "");
	  removeRacerPhoto(list_item.attr("data-racer-id"));
	}
  });

  make_discardable($(".assigned"));
});


function changeRacerPhotoAjax(racer, photo) {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'photo.assign',
                 repo: g_photo_repo_name,
                 racer: racer,
                 photo: photo}});
}

function removeRacerPhoto(previous) {
  changeRacerPhotoAjax(previous, '');
}


// Clicking a photo opens the photo window (js/photo-editor.js): crop it, turn
// it, delete it, or -- one assigned to a racer -- replace it.
function showPhotoCropModal(img, repo_name, basename, time) {
  var li = $(img).closest('li[data-racer-id]');
  var racerid = li.length ? li.attr('data-racer-id') : null;
  var name = li.find('.racer-name').first().text();
  // Replacing or deleting changes the lists; they're redrawn when it closes
  var changed = false;
  PhotoEditor.open({
    repo: repo_name,
    photo: basename,
    racerid: racerid,
    can_delete: true,
    title: racerid ? (repo_name == 'car' ? 'Car photo: ' : 'Racer photo: ') + name : basename,
    file_name: name || 'photo',
    on_uploaded: function() { changed = true; },
    on_deleted: function() { changed = true; },
    on_close: function() { if (changed) location.replace(location.href); },
  });
}

// Delete Photos: the ones not assigned to a racer, or all of them
function show_delete_photos_modal() {
  $("#delete_photos_modal input[name='which']").prop('checked', false);
  $("#delete_photos_modal input[name='which']:enabled").first().prop('checked', true);
  show_modal("#delete_photos_modal", function(event) {
    var which = $("#delete_photos_modal input[name='which']:checked").val();
    if (!which) return;
    close_modal("#delete_photos_modal");
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'photo.delete-many',
                   repo: g_photo_repo_name,
                   which: which},
            success: function(data) {
              location.replace(location.href);
            }});
  });
}

// For #upload-target div:
Dropzone.options.uploadTarget = {
  paramName: 'photo',
  dictDefaultMessage: 'Drop ' + (g_photo_repo_name == 'car' ? 'car' : 'racer')
                      + ' photos here to upload',
  maxFilesize: 8,
  acceptedFiles: 'image/*',
  // dropzone considers the upload successful as long as there was an HTTP response.  We need to look at the
  // message that came back and determine whether the file was actually accepted.
  success: function(file, response) {
    console.log('Dropzone success:', file, response);  // TODO
    if (response.outcome.summary == 'failure') {
      file.status = 'error';
      file.previewElement.querySelectorAll("[data-dz-errormessage]")[0].textContent =
        response.outcome.description;
      file.previewElement.classList.add("dz-error");
    } else {
      var uploaded
      if (response.hasOwnProperty('uploaded')) {
        var uploaded = response.uploaded;
        var thumb = response.thumbnail;
        $('.photothumbs h2').remove();
        var img =
          $('<img class="unassigned-photo"/>')
            .attr('data-image-filename', uploaded)
            .attr('src', thumb)
            .attr('onclick', 'showPhotoCropModal(this, ' +
                      '\'' + g_photo_repo_name + '\', ' +
                      '\'' + uploaded + '\', 0)');
        img.wrap('<div class="thumbnail"/>')
          .parent()
          .appendTo('.photothumbs');
        make_draggable_photo(img);

        $('.photothumbs').sort(function(a, b) {
          var aa = a.find('img').attr('data-image-filename');
          var bb = b.find('img').attr('data-image-filename');
          if (aa < bb) return -1;
          if (bb < aa) return  1;
          return 0;
        });
      }
      file.previewElement.classList.add("dz-success");
    }
  },
  init: function() {
    var dz = this;

    this.on("complete", function(file) {
        if (file.status == 'success') {
          dz.removeFile(file);
        }
      });
  }
};


//////////////////// For find-racer box:

function search_for_racers(search_string) {
  remove_search_highlighting();

  var domain = $("span.racer-name, span.car-number");
  var find_count = domain.filter(function() {
    // this = <span> element for name or car number
    return $(this).text().toLowerCase().indexOf(search_string) != -1;
  }).length;

  if (find_count != 0) {
    domain.contents().each(function() {
      if (this.nodeType === 3) {  // Node.TEXT_NODE Text node
        // $.text() ignores any <span> elements within and just presents the
        // text alone.
        var where = $(this).text().toLowerCase().indexOf(search_string);
        if (where != -1) {
          var match = this.splitText(where);
          match.splitText(search_string.length);
          $(match).wrap('<span class="found-racer"></span>');
        }
      }
    });
    scroll_to_nth_found_racer(1);
  }

  
  return find_count;
}

// Returns true if processed as a barcode scan
function maybe_barcode(raw_search) {
  if (raw_search.startsWith('PWD') && raw_search.endsWith('.')) {
    $.ajax(g_action_url,
           {type: 'GET',
            data: {query: 'racer.list',
                   barcode: raw_search},
            success: function (data) {
              if (data.hasOwnProperty('racers')) {
                var racers = data.racers;
                if (racers.length == 1 && racers[0].hasOwnProperty('racerid')) {
                  console.log('racer.list finds racerid ' + racers[0].racerid);
                  if (data.hasOwnProperty('new-row')) {
                    // console.log('new-row property', data['new-row']);
                    // console.log('New row racerid', racers[0].racerid);
                    // console.log('location.href', window.location.href);
                    // Reload the page, with the new racerid
                    var params = new URLSearchParams(window.location.search);
                    params.set('racerid', racers[0].racerid);
                    window.location.search = params.toString();
                  } else {
                    scroll_to_racerid(racers[0].racerid);
                  }
                }
              }
            }
           });
    return true;
  } else {
    return false;
  }
}

function remove_search_highlighting() {
  $("span.found-racer").each(function() {
    var p = $(this).parent();
    $(this).contents().unwrap();
    p.get()[0].normalize();
  });
}
function scroll_to_nth_found_racer(index) {
  var nth = $("span.found-racer").eq(index - 1).closest('li');
  if (nth.length > 0) {
    console.log('scroll_to_racerid to ', nth.attr('data-racer-id'));
    scroll_to_racerid(nth.attr('data-racer-id'));
  }
}
