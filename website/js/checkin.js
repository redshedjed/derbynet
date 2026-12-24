// Requires dashboard-ajax.js
// Requires modal.js

// Maps partitionid to highest existing carnumber for that partitionid
g_next_carnumbers = [];
g_poll_max_interval = 0;
function poll_max_carnumbers() {
  $.ajax(g_action_url,
         {type: 'GET',
          data: {query: 'poll',
                 values: 'car-numbers'},
          success: function (data) {
            if (data["cease"]) {
              clearInterval(g_poll_max_interval);
              window.location.href = '../index.php';
              return;
            }
            if (data.hasOwnProperty('car-numbers')) {
              read_next_carnumbers(data['car-numbers']);
            }
          }
         });
}

// carnos is an array of {partitionid, next_carnumber}
function read_next_carnumbers(carnos) {
  for (var i = 0; i < carnos.length; ++i) {
    g_next_carnumbers[parseInt(carnos[i].partitionid)] =
      carnos[i].next_carnumber;
  }
}
function next_carnumber(partitionid) {
  return g_next_carnumbers[partitionid] || 999;
}
$(function() {
  g_poll_max_interval = setInterval(poll_max_carnumbers, 10000);
  poll_max_carnumbers();

  $("#edit_partition").on('change', function(event) {
    // The car number field is updatable only for new racers
    if ($("#edit_carno").attr('data-updatable')) {
      var p = parseInt($("#edit_partition").val());
      if (p && p >= 0) {
        $("#edit_carno").val(next_carnumber(p));
      }
    }
  });
});

// var g_order specified in checkin.php

// This executes when a "Checked In?" switch changes.
function handlechange_passed(cb, event) {
  // cb is the checkbox element, with name "passed-" plus the racer id, e.g., passed-1234
  // 7 = length of "passed-" prefix
  var racer = cb.name.substring(7);
  var name = $("#firstname-" + racer).text() + ' ' + $("#lastname-" + racer).text();
  if (!cb.checked && !confirm("Are you sure you want to unregister " + name + "?")) {
	cb.checked = true;
	return;
  }
  var value = cb.checked ? 1 : 0;
  // Only for the switch itself or a barcode scan.  Taking a photo also changes the
  // switch, but through jQuery, so the event isn't a real one.
  var show_marking = event instanceof Event;

  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'racer.pass',
                 racer: racer,
                 value: value},
          own_failures: true,
          success: function(data) {
            if (data.outcome.summary != 'success') {
              // Put the switch back, and say why in words
              $(cb).prop('checked', !value);
              flipswitch_refresh(cb);
              alert(check_in_problem(data, name, value));
            } else if (value && show_marking) {
              show_checked_in_modal(name, $("#car-number-" + racer).text());
            }
          }
         });
}

// Why checking a racer in (value 1) or undoing it (0) didn't work, in words.
// Mobile Check-In has the same.
function check_in_problem(data, name, value) {
  var code = data && data.outcome ? data.outcome.code : '';
  if (code == 'alreadyscheduled') {
    return name + " has already raced, so their check-in can't be "
      + (value ? 'changed' : 'undone') + '.';
  }
  if (code == 'notauthorized') {
    return value ? "You're not allowed to check racers in."
      : "You're not allowed to undo a check-in.  Ask the race coordinator.";
  }
  if (code == 'notunique') {
    return "Couldn't tell which racer that is.";
  }
  return (data && data.outcome && data.outcome.description) || "That didn't work.";
}

// What to do with the car, once its racer is checked in
function show_checked_in_modal(name, car_number) {
  $("#checked_in_name").text(name);
  $("#checked_in_number").text(car_number);
  show_modal("#checked_in_modal", "#checked_in_ok", function(event) {
    close_modal("#checked_in_modal");
  });
}

// This executes when a checkbox for "Exclusively by Scout" is clicked.
function handlechange_xbs(cb) {
  // cb is the checkbox element, with name "xbs-" plus the racer id, e.g., xbs-1234
  // 4 = length of "xbs-" prefix
  var racer = cb.name.substring(4);
  var value = cb.checked ? 1 : 0;

  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'award.xbs',
                 racer: racer,
                 value: value},
         });
}

// Two <select> controls for choosing partitions (namely, the one in the
// #edit_racer_modal and the one in the #bulk_who for car numbering) have an
// "(Edit partitions)" entry for manipulating the list of partitions.
function on_edit_partition_change(select, partitions_modal) {
  var select = $(select);
  if (select.val() < 0) {
    // Close any secondary or tertiary modals, which would be in front of partitions_modal.
    while (g_modal_dialogs.length > 1) {
      pop_modal();
    }
    push_modal(partitions_modal);
    select.val(select.prop('last-selected')).trigger('change');
  } else {
    select.prop('last-selected', select.val());
  }
}

function callback_after_partition_modal(op, arg) {
  console.log('callback_after_partition_modal', op, arg);
  if (op == 'add') {  // arg = {partitionid, name}
    poll_max_carnumbers();
    var opt = $("<option/>")
      .attr('value', arg.partitionid)
        .text(arg.name);
    opt.appendTo("#edit_partition");
    opt.clone().appendTo("#bulk_who");
    // Delete "Default" partition, if any, after creating a real partition
    $("#edit_partition option[value=0]").remove();
    $("#bulk_who option[value=0]").remove();
    divid = -1;
    // Move the "Edit Partitions" option to the end and select the new partition
    $("#edit_partition").append($("#edit_partition option[value=" + divid + "]"))
      .val(arg.partitionid).trigger('change');
    mobile_select_refresh("#edit_partition");
    $("#bulk_who").append($("#bulk_who option[value=" + divid + "]"))
      .val(arg.partitionid);
    mobile_select_refresh("#bulk_who");
  } else if (op == 'delete') {  // arg = {partitionid}
    $("#edit_partition option[value=" + arg.partitionid + "]").remove();
    $("#bulk_who option[value=" + arg.partitionid + "]").remove();
  } else if (op == 'rename') {  // arg = {partitionid, name}
    $("#edit_partition option[value=" + arg.partitionid + "]").text(arg.name);
    $("#bulk_who option[value=" + arg.partitionid + "]").text(arg.name);
    // Change the name for every racer in that partition
    $("#main_tbody td[data-partitionid=" + arg.partitionid + "]").text(arg.name);
  } else if (op == 'reorder') { // arg = array of partitionid
    for (var i = 0; i < arg.length; ++i) {
      var divid = arg[i];
      // Move the existing elements around
      $("#edit_partition").append($("#edit_partition option[value=" + divid + "]"));
      $("#bulk_who").append($("#bulk_who option[value=" + divid + "]"));
    }
    // Move the "Edit Partitions" option to the end
    divid = -1;
    $("#edit_partition").append($("#edit_partition option[value=" + divid + "]"));
    $("#bulk_who").append($("#bulk_who option[value=" + divid + "]"));
  }
  update_partition_filter();
  apply_search_and_filters();
}

function show_edit_racer_form(racerid) {
  var first_name = $('#firstname-' + racerid).text();
  var last_name = $('#lastname-' + racerid).text();
  var car_no = $('#car-number-' + racerid).text();
  var car_name = $('#car-name-' + racerid).text();

  var class_name = $('#class-' + racerid).text();
  var rank_name = $('#rank-' + racerid).text();

  $("#edit_racer").val(racerid);

  $("#edit_firstname").val(first_name);
  $("#edit_lastname").val(last_name);

  $("#edit_carno").removeAttr('data-updatable').val(car_no);
  $("#edit_carname").val(car_name);

  var partitionid = $('#div-' + racerid).attr('data-partitionid');
  $("#edit_partition").val(partitionid).prop('last-selected', partitionid);
  $("#edit_partition").trigger("change");

  $("#delete_racer_button").removeClass('hidden');

  show_modal("#edit_racer_modal", "#edit_firstname", function(event) {
    handle_edit_racer();
    return false;
  });
}

function show_new_racer_form() {
  $("#edit_racer").val(-1);

  $("#edit_firstname").val("");
  $("#edit_firstname").trigger("focus");

  $("#edit_lastname").val("");

  var partitionid = $("#edit_partition option").first().attr('value');
  
  $("#edit_carno").attr('data-updatable', '1').val(next_carnumber(partitionid));
  $("#edit_carname").val("");

  $("#edit_partition").val(partitionid).prop('last-selected', partitionid);
  $("#edit_partition").trigger("change");

  $("#delete_racer_button").addClass('hidden');
  
  show_modal("#edit_racer_modal", "#edit_firstname", function(event) {
    handle_edit_racer();
    return false;
  });
}

function handle_edit_racer() {
  close_modal("#edit_racer_modal");

  var racerid = $("#edit_racer").val();

  var new_firstname = $("#edit_firstname").val().trim();
  var new_lastname = $("#edit_lastname").val().trim();
  var new_carno = $("#edit_carno").val().trim();
  var new_carname = $("#edit_carname").val().trim();

  var new_div_id = $("#edit_partition").val();
  var new_div_name = $('[value="' + new_div_id + '"]', $("#edit_partition")).text();

  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: racerid >= 0 ? 'racer.edit' : 'racer.add',
                 racer: racerid,
                 firstname: new_firstname,
                 lastname: new_lastname,
                 carno: new_carno,
                 carname: new_carname,
                 // (Trophy eligibility isn't sent, so it stays as it was; it's
                 // changed with Bulk Eligibility.)
                 partitionid: new_div_id},
          success: function(data) {
            if (new_div_id <= 0) {
              // Default partition id, used for the first racer (only); load the real partition id
              location.reload(true);
            }
            if (data.hasOwnProperty('warnings')) {
              window.alert("WARNING: " + data.warnings[0]);
            }
            if (data.hasOwnProperty('car-numbers')) {
              read_next_carnumbers(data['car-numbers']);
            }
            if (data.hasOwnProperty('new-row')) {
              var row = addrow0(data['new-row']);
              flipswitch(row.find('input[type="checkbox"].flipswitch'));
              setTimeout(function() { scroll_and_flash_row(row); }, 100);
            } else {
              console.log('Changing partition to ' + new_div_name);
              $("#div-" + racerid)
                .attr('data-partitionid', new_div_id)
                .attr('data-div-sortorder', data['partition-sortorder'])
                .text(new_div_name);
              $("#lastname-" + racerid).text(new_lastname);
              $("#firstname-" + racerid).text(new_firstname);
              $("#car-number-" + racerid).attr('data-car-number', new_carno).text(new_carno);
              $("#car-name-" + racerid).text(new_carname);
            }

            update_partition_filter();
            sort_checkin_table();
          },
         });
}

function handle_delete_racer() {
  close_modal("#edit_racer_modal");

  var racerid = $("#edit_racer").val();

  var first_name = $('#firstname-' + racerid).text();
  var last_name = $('#lastname-' + racerid).text();
  var car_no = $('#car-number-' + racerid).text();

  if (confirm("Really delete car #" + car_no + ": " + first_name + " " + last_name + "?")) {
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'racer.delete',
                   racer: racerid}
           });
  }

  return false;
}


function show_bulk_form() {
  show_modal("#bulk_modal", function(event) {
    return false;
  });
}

function bulk_who_value() {
  if ($("#bulk_who").val() == 'all') {
    return 'all';
  }
  return 'd' + $("#bulk_who").val();
}

function bulk_check_in(value) {
  close_modal_leave_background("#bulk_modal");
  $("#bulk_details_title").text(value ? "Bulk Check-In" : "Bulk Check-In Undo");
  $("#who_label").text(value ? "Check in racers in" : "Undo check-in of racers in");
  $("#bulk_details div.hidable").addClass("hidden");

  show_modal("#bulk_details_modal", function(event) {
    close_modal("#bulk_details_modal");
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'racer.bulk',
                   what: 'checkin',
                   who: bulk_who_value(),
                   value: value ? 1 : 0},
           });
    return false;
  });
}


function on_bulk_numbering_change() {
  $("#bulk_numbering_start").prop('disabled', $("#number_auto").is(':checked'));
  if (!$("#number_auto").is(':checked')) {
    $("#numbering_start_div").slideDown(500);
    $("#bulk_numbering_explanation").slideUp(500);
    $("#bulk_numbering_start").trigger("focus");
  } else {
    $("#numbering_start_div").slideUp(500);
    $("#bulk_numbering_explanation").slideDown(500);
  }
}
$(function() {
  $("#number_auto").on('change', on_bulk_numbering_change);
});

function bulk_numbering() {
  close_modal_leave_background("#bulk_modal");
  $("#bulk_details_title").text("Bulk Renumbering");
  $("#who_label").text("Assign car numbers to");
  $("#bulk_details div.hidable").addClass("hidden");
  $("#numbering_controls").removeClass("hidden");

  show_modal("#bulk_details_modal", function(event) {
    close_modal("#bulk_details_modal");
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'racer.bulk',
                   what: 'number',
                   who: bulk_who_value(),
                   auto: $("#number_auto").is(':checked') ? 1 : 0,
                   start: $("#bulk_numbering_start").val(),
                  }
           });
    
    return false;
  });
}

function bulk_eligibility() {
  close_modal_leave_background("#bulk_modal");
  $("#bulk_details_title").text("Bulk Eligibility");
  $("#who_label").text("Change eligibility for");
  $("#bulk_details div.hidable").addClass("hidden");
  $("#elibility_controls").removeClass("hidden");

  show_modal("#bulk_details_modal", function(event) {
    close_modal("#bulk_details_modal");
    $.ajax(g_action_url,
           {type: 'POST',
            data: {action: 'racer.bulk',
                   what: 'eligibility',
                   who: bulk_who_value(),
                   value: $("#bulk_eligible").is(':checked') ? 1 : 0},
           });
    
    return false;
  });
}

// Sorting the table: click a column's header to sort by it (alphabetically,
// or numerically for car numbers); click it again to reverse.  g_order is the
// column (set first in checkin.php, from ?order=), g_order_reversed the
// direction.  Both are kept for the browser session, so the table stays in
// the chosen order when racers are edited and when the page is reloaded.
var g_order_reversed = false;

// Text and numbers alike, numbers in numeric order ("Den 2" before "Den 10")
// and letters regardless of case
function compare_values(a, b) {
  if (typeof a == 'number' && typeof b == 'number') {
    return a - b;
  }
  return String(a).localeCompare(String(b), undefined, {numeric: true, sensitivity: 'base'});
}
function compare_first(a, b) {
  for (var i = 0; i < a[0].length; ++i) {
    var c = compare_values(a[0][i], b[0][i]);
    if (c != 0) return c;
  }
  return 0;
}

function handle_sorting_event(event) {
  var order = $(event.currentTarget).attr('data-order');
  // The same column again reverses it
  g_order_reversed = (order == g_order) ? !g_order_reversed : false;
  g_order = order;
  try {
    sessionStorage.setItem('checkin-sort', JSON.stringify({order: g_order, reversed: g_order_reversed}));
  } catch (e) {}
  sort_checkin_table();
  return false;
}

function cell_text(row, selector) {
  var cell = row.querySelector(selector);
  return cell ? cell.textContent.trim() : '';
}

// What a row sorts by: the chosen column, then last name, then first name
function sorting_key(row) {
  var last = cell_text(row, '.sort-lastname');
  var first = cell_text(row, '.sort-firstname');
  var key;
  if (g_order == 'partition') {
    key = cell_text(row, '[data-div-sortorder]');
  } else if (g_order == 'car') {
    var n = parseInt(cell_text(row, '.sort-car-number'));
    key = isNaN(n) ? Number.MAX_SAFE_INTEGER : n;  // (no car number: last)
  } else if (g_order == 'first') {
    return [first, last];
  } else if (g_order == 'carname') {
    key = cell_text(row, '.carname');
  } else if (g_order == 'passed') {
    var box = row.querySelector('.checkin-status input[type=checkbox]');
    key = box && box.checked ? 0 : 1;  // checked in first
  } else /* 'name' */ {
    return [last, first];
  }
  return [key, last, first];
}

function sort_checkin_table() {
  var row_array = [];
  var rows = $("#main_tbody").get(0).getElementsByTagName('tr');

  for (var j = 0; j < rows.length; ++j) {
    row_array.push([sorting_key(rows[j]), rows[j]]);
  }

  row_array.sort(function(a, b) {
    return g_order_reversed ? compare_first(b, a) : compare_first(a, b);
  });

  var tb = $("#main_tbody").get(0);

  for (var j = 0; j < row_array.length; ++j) {
    tb.appendChild(row_array[j][1]);
  }
  apply_search_and_filters();  // also stripes the rows

  // The sorted column's header shows the direction
  $("thead a[data-order]").removeClass('sorted sorted-reversed');
  $("thead a[data-order='" + g_order + "']")
    .addClass(g_order_reversed ? 'sorted sorted-reversed' : 'sorted');
}

// Back to the order chosen earlier in this browser session, if any
$(function() {
  try {
    var saved = JSON.parse(sessionStorage.getItem('checkin-sort'));
    if (saved && saved.order) {
      g_order = saved.order;
      g_order_reversed = !!saved.reversed;
    }
  } catch (e) {}
  restore_search_and_filters();
  sort_checkin_table();
});

// Searching and filtering the table.  The search box looks in every column:
// each word typed has to appear somewhere in the row ("smith 10").  The Filters
// panel has groups of choices: a racer has to match one of the ticked choices in
// each group that has any.  A row is shown if it matches both.  Like the sorting
// order, they're kept for the browser session, so they survive the page reloading.

// For comparing: regardless of case and accents.  Gives one character for each
// character of s, so positions in the result are positions in s.
function fold_text(s) {
  return s.replace(/[^]/g, function(c) {
    return c.normalize('NFD').charAt(0).toLowerCase().charAt(0);
  });
}

function search_words() {
  return fold_text($("#racer-search-text").val().normalize('NFC')).split(/\s+/)
    .filter(function(w) { return w != ''; });
}

// The text nodes the search box looks in: every column's text, but not the
// labels of the switches, which are the same in every row.
function searchable_text_nodes(row) {
  var nodes = [];
  $(row).find('[data-div-sortorder], .sort-car-number, .sort-lastname, .sort-firstname,'
              + ' .carname, .checkin-status')
    .contents().each(function() {
      if (this.nodeType === Node.TEXT_NODE) {
        nodes.push(this);
      }
    });
  return nodes;
}

// The ticked choices, as {group name: [values]}, for groups with any
function ticked_filters() {
  var filters = {};
  $("#filters-panel input:checked").each(function() {
    var name = $(this).closest('[data-filter]').attr('data-filter');
    (filters[name] = filters[name] || []).push(this.value);
  });
  return filters;
}

function row_matches_filter(row, name, value) {
  function has_photo(repo, placeholder) {
    return $(row).find("img[data-repo='" + repo + "']").attr('src') != placeholder;
  }
  switch (name) {
  case 'partition':
    return $(row).find('[data-partitionid]').attr('data-partitionid') == value;
  case 'photo':
    var head = has_photo('head', 'img/photo-headshot.png');
    var car = has_photo('car', 'img/photo-car.png');
    return value == 'no-head' ? !head : value == 'no-car' ? !car : head && car;
  case 'passed':
  case 'xbs':
    return $(row).find("input[name^='" + name + "-']").is(':checked') == (value == 'yes');
  }
  return true;
}

function row_matches_filters(row, filters) {
  return Object.keys(filters).every(function(name) {
    return filters[name].some(function(value) { return row_matches_filter(row, name, value); });
  });
}

// Marks the searched-for words in one text node
function highlight_words(node, words) {
  var text = fold_text(node.data);
  var marked = [];  // marked[i] is true if character i is part of a match
  words.forEach(function(word) {
    for (var at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
      for (var i = at; i < at + word.length; ++i) {
        marked[i] = true;
      }
    }
  });
  // Working backward, so earlier positions in node stay good
  for (var end = text.length; end > 0; --end) {
    if (marked[end - 1]) {
      var start = end - 1;
      while (start > 0 && marked[start - 1]) {
        --start;
      }
      var match = node.splitText(start);
      match.splitText(end - start);
      $(match).wrap('<span class="found-racer"></span>');
      end = start + 1;
    }
  }
}

function remove_search_highlighting() {
  $("span.found-racer").each(function() {
    var p = this.parentNode;
    $(this).contents().unwrap();
    p.normalize();
  });
}

function apply_search_and_filters() {
  remove_search_highlighting();

  var words = search_words();
  var filters = ticked_filters();

  var rows = $("#main_tbody tr");
  var shown = 0;
  rows.each(function() {
    var nodes = searchable_text_nodes(this);
    var texts = nodes.map(function(node) { return fold_text(node.data); });
    var matches = row_matches_filters(this, filters)
        && words.every(function(word) {
          return texts.some(function(text) { return text.indexOf(word) >= 0; });
        });
    this.classList.toggle('filtered-out', !matches);
    if (matches) {
      ++shown;
      this.classList.remove('d0', 'd1');
      this.classList.add('d' + (shown & 1));
      if (words.length > 0) {
        nodes.forEach(function(node) { highlight_words(node, words); });
      }
    }
  });

  var active = is_searching_or_filtering();
  $("#racer-count").text(active ? shown + ' of ' + rows.length + ' racers'
                         : rows.length + (rows.length == 1 ? ' racer' : ' racers'));
  $("#clear-filters").toggleClass('hidden', !active);
  $("#no-matching-racers").toggleClass('hidden', !active || shown > 0);
  $("#filters-show").text(shown == 1 ? 'Show 1 racer' : 'Show ' + shown + ' racers');
  show_active_filters();
}

// A chip for each ticked choice, which removes it, and the count on the button
function show_active_filters() {
  var ticked = $("#filters-panel input:checked");
  $("#filters-count").text(ticked.length).toggleClass('hidden', ticked.length == 0);
  $("#filters-clear").prop('disabled', ticked.length == 0);
  $("#active-filters").empty();
  ticked.each(function() {
    var box = this;
    var label = $(box).siblings('span').text();
    $("<button type='button' class='filter-chip'/>")
      .text(label)
      .append("<span aria-hidden='true'>\u00d7</span>")
      .attr('aria-label', 'Remove filter: ' + label)
      .on('click', function() {
        box.checked = false;
        on_search_or_filter_change();
      })
      .appendTo("#active-filters");
  });
}

function is_searching_or_filtering() {
  return $("#racer-search-text").val().trim() != '' ||
    $("#filters-panel input:checked").length > 0;
}

function on_search_or_filter_change() {
  try {
    sessionStorage.setItem('checkin-filters',
                           JSON.stringify({search: $("#racer-search-text").val(),
                                           filters: ticked_filters()}));
  } catch (e) {}
  apply_search_and_filters();
}

function restore_search_and_filters() {
  update_partition_filter();
  var saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem('checkin-filters'));
  } catch (e) {}
  saved = saved || {};
  var filters = saved.filters || {};
  $("#racer-search-text").val(saved.search || '');
  $("#filters-panel input").each(function() {
    var name = $(this).closest('[data-filter]').attr('data-filter');
    this.checked = (filters[name] || []).includes(this.value);
  });
}

function clear_filters() {
  $("#filters-panel input").prop('checked', false);
  on_search_or_filter_change();
}

function clear_search_and_filters() {
  $("#racer-search-text").val('');
  clear_filters();
}

function show_filters_panel() {
  document.getElementById('filters-panel').showModal();
}
function close_filters_panel() {
  document.getElementById('filters-panel').close();
}

// The partition filter offers the partitions that have racers in the table, with
// how many
function update_partition_filter() {
  var choices = $("#filters-panel [data-filter='partition'] .filter-choices");
  var ticked = ticked_filters()['partition'] || [];
  var partitions = {};
  $("#main_tbody [data-partitionid]").each(function() {
    var id = $(this).attr('data-partitionid');
    partitions[id] = partitions[id] ||
      {name: $(this).text(), sortorder: Number($(this).attr('data-div-sortorder')), count: 0};
    ++partitions[id].count;
  });
  choices.empty();
  Object.keys(partitions).sort(function(a, b) {
    return partitions[a].sortorder - partitions[b].sortorder;
  }).forEach(function(id) {
    $("<label/>")
      .append($("<input type='checkbox'/>").val(id).prop('checked', ticked.includes(id)))
      .append($("<span/>").text(partitions[id].name))
      .append($("<small/>").text(partitions[id].count))
      .appendTo(choices);
  });
}

// Checking a racer in, or taking a photo, can mean the row no longer matches
// the filters.  Give it a moment before it goes, so it's clear what happened.
var g_refilter_timeout = 0;
$(document).on('ajaxSuccess', function() {
  if (is_searching_or_filtering()) {
    clearTimeout(g_refilter_timeout);
    g_refilter_timeout = setTimeout(apply_search_and_filters, 1000);
  }
});

function on_search_input() {
  var raw_search = $("#racer-search-text").val();
  // A barcode scanner types its text here, possibly after what's being searched
  // for.  Barcodes start with PWD (case-sensitive) and end with a period.
  var barcode = raw_search.match(/PWD[^.]*\.?$/);
  if (barcode) {
    if (maybe_barcode(barcode[0])) {
      $("#racer-search-text").val(raw_search.substring(0, barcode.index));
      on_search_or_filter_change();
    }
    // Otherwise there's more of the barcode to come
    return;
  }
  on_search_or_filter_change();
}

// Typing anywhere on the page goes to the search box.  This is especially
// important with barcode scanners, as a lack of focus would ignore the scanned
// text.
function global_keypress(event) {
  if (g_modal_dialogs.length > 0 || document.getElementById('filters-panel').open || event.ctrlKey || event.altKey || event.metaKey ||
      event.which <= 32 ||  // Enter and space work the control that has focus
      $(document.activeElement).is("input[type='search']")) {
    return;
  }
  // The key itself arrives in the search box, once that has focus.
  $("#racer-search-text").trigger("focus");
}

$(function() {
  $("#racer-search-text").on('input', on_search_input)
    .on('keydown', function(event) {
      if (event.key == 'Escape') {
        $(this).val('');
        on_search_or_filter_change();
      }
    });
  $("#filters-panel").on('change', 'input', on_search_or_filter_change)
    .on('click', function(event) {
      if (event.target === this) {  // outside the panel, on the backdrop
        close_filters_panel();
      }
    });
  $(document).on('keypress', global_keypress);
});

// Clicking a racer's row, or pressing Enter on it, opens the form to change the
// racer, except on the photos and switches.
$(function() {
  $("#main_tbody").on('click', 'tr', function(event) {
    if ($(event.target).closest('a, input, label, .flipswitch').length > 0 ||
        String(window.getSelection()) != '') {  // dragged to select some text
      return;
    }
    show_edit_racer_form($(this).attr('data-racerid'));
  }).on('keydown', 'tr', function(event) {
    if (event.key == 'Enter' && event.target === this) {
      event.preventDefault();
      show_edit_racer_form($(this).attr('data-racerid'));
    }
  });
});

// g_action_on_barcode is set in checkin.php with a value persisted in the PHP
// session for this user.
$(function() {
  $("input[name='barcode-handling']").prop('checked', false);
  $("input[name='barcode-handling'][value='" + g_action_on_barcode + "']").prop('checked', 'checked');
  mobile_radio_refresh($("#barcode_settings_modal input[type=radio]"));

  $("#barcode_settings_modal input[type=radio]")
    .on('change', on_barcode_handling_change);
});
function handle_barcode_button_click() {
  show_modal("#barcode_settings_modal", function(event) {
    close_modal("#barcode_settings_modal");
    console.log($("#barcode_settings_modal input[type=radio]:checked"));
    return false;
  });
}
function on_barcode_handling_change() {
  g_action_on_barcode = $("input[name='barcode-handling']:checked").val();
  // Update the session to persist this choice
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'session.write',
                 'session_barcode-action': g_action_on_barcode}
         });

  return false;
}

function update_qrcode() {
  $("#mobile-checkin-qrcode").empty();
  // The code carries the key, so whoever scans it doesn't have to log in
  var url = $("#mobile-checkin-url").val();
  url += (url.indexOf('?') < 0 ? '?' : '&') + 'key=' + encodeURIComponent(g_mobile_checkin_key);
  new QRCode(document.getElementById('mobile-checkin-qrcode'),
             {text: url,
              width: 200,
              height: 200});
}
function handle_qrcode_button_click() {
  update_qrcode();
  show_modal("#qrcode_settings_modal");
}
// A new key: phones that scanned the old code can't check racers in any more
// (unless someone logged in on them)
function on_new_mobile_checkin_key() {
  $.ajax(g_action_url,
         {type: 'POST',
          data: {action: 'mobile-checkin.new-key'},
          success: function(json) {
            if (json.outcome.summary == 'success') {
              g_mobile_checkin_key = json.key;
              update_qrcode();
            }
          }
         });
}
function on_mobile_checkin_submit() {
  update_qrcode();
  return false;
}

$(function() {
  // The address in the QR code (update_qrcode adds the Mobile Check-In key);
  // the code follows as the address is edited
  $("#mobile-checkin-url").val(g_preferred_urls[0] + "/mcheckin.php");
  $("#mobile-checkin-url").on('keyup mouseup', update_qrcode);
  $("#mobile-checkin-form").on('submit', on_mobile_checkin_submit);
});

// Called when a new row gets added by "New Racer", or for any barcode action.
function scroll_and_flash_row(row) {
  if (row.hasClass('filtered-out')) {
    clear_search_and_filters();
  }
  scroll_to_row(row);

  row.addClass('highlight');
  setTimeout(function() {
    row.removeClass('highlight');
  }, 250);
  setTimeout(function() {
    row.addClass('highlight');
  }, 500);
  setTimeout(function() {
    row.removeClass('highlight');
  }, 750);
}

// Returns true if processed as a barcode scan
function maybe_barcode(raw_search) {
  if (raw_search.startsWith('PWD') && raw_search.endsWith('.')) {
    $.ajax(g_action_url,
           {type: 'GET',
            data: {query: 'racer.list',
                   barcode: raw_search},
            success: function (data) {
              console.log('racer.list returns', data);  // TODO
              if (data.hasOwnProperty('racers')) {
                var racers = data.racers;
                if (racers.length == 1 && racers[0].hasOwnProperty('racerid')) {
                  console.log('racer.list finds racerid ' + racers[0].racerid);
                  if (data.hasOwnProperty('car-numbers')) {
                    read_next_carnumbers(data['car-numbers']);
                  }
                  if (data.hasOwnProperty('new-row')) {
                    console.log('new-row property', data['new-row']);
                    var row = addrow0(data['new-row']);
                    console.log('added row', row);
                    flipswitch(row.find('input[type="checkbox"].flipswitch'));
                    setTimeout(function() { apply_barcode_action(racers[0].racerid); }, 100);
                  } else {
                    apply_barcode_action(racers[0].racerid);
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

function apply_barcode_action(racerid) {
  var row = $("tr[data-racerid=" + racerid + "]");

  scroll_and_flash_row(row);

  var racerid = row.attr('data-racerid');
  if (g_action_on_barcode == "locate") {
  } else if (g_action_on_barcode == "checkin") {
    var cb = $("#passed-" + racerid);

    setTimeout(function() {
      cb.prop('checked', true);
      // This will update the flipswitch, post the check-in, and then show how to
      // mark the car.  The next scan has to wait until that's closed.
      cb[0].dispatchEvent(new Event('change', {bubbles: true}));
    }, 750);
  } else {  // racer-photo, car-photo
    var repo = g_action_on_barcode == "racer-photo" ? "head" : "car";
    setTimeout(function() {
      console.log('show_photo_modal ' + racerid + ', ' + repo);
      show_photo_modal(racerid, repo, 'capture');
    }, 750);
  }
}

function scroll_to_row(row) {  // row is a jquery for one tr element
  console.log('scroll_to_row', row);
  var div = $("#main-checkin-table-div");
  var th_height = $("#main-checkin-table th").eq(0).closest('tr').height();
  // delta is the number of pixels from the top of the table to the middle of the row
  var delta = row.offset().top + row.height() / 2 - $("#main-checkin-table").offset().top;

  // pixels from the top of the div that vertically centers the tr, excluding the th row
  var goal = (div.height() - th_height) / 2 + th_height;

  // scrollTop + goal = delta, so scrollTop = delta - goal

  var padding = 10;  // 10 pixels vertical padding on tbody
  $("#main-checkin-table-div").animate({scrollTop: delta - goal + padding});
}

$(function() {
  $("thead a[data-order]").on('click', handle_sorting_event);
});


// TODO We might be in a better position to know the row number (and parity)
// than the server (which sends rowno).
function make_table_row(racer, xbs) {
  var tr = $('<tr/>').attr('data-racerid', racer.racerid)
      .attr('tabindex', 0)
      .addClass('d' + (racer.rowno & 1))
      .toggleClass('den_scheduled', racer.denscheduled)
      .toggleClass('exclude', racer.exclude);
  tr.append($('<td>')
            .attr('id', 'div-' + racer.racerid)
            .attr('data-partitionid', racer.partitionid)
            .attr('data-div-sortorder', racer.partition_sortorder)
            .text(racer.partition));

  tr.append($('<td class="sort-firstname"/>')
            .attr('id', 'firstname-' + racer.racerid)
            .text(racer.firstname));
  tr.append($('<td class="sort-lastname"/>')
            .attr('id', 'lastname-' + racer.racerid)
            .text(racer.lastname));

  // The car's name isn't a column, but it's kept (hidden) for the edit
  // dialog, sorting and searching
  tr.append($('<td class="photos"/>').attr('id', 'photo-' + racer.racerid)
            .append($('<a href="javascript:show_racer_photo_modal(' + racer.racerid + ')"/>')
                    .attr('title', 'Racer photo')
                    .append($('<img class="checkin-photo" data-repo="head" alt="Racer photo"/>')
                            .attr('src', racer.headshot)))
            .append($('<a href="javascript:show_car_photo_modal(' + racer.racerid + ')"/>')
                    .attr('title', 'Car photo')
                    .append($('<img class="checkin-photo" data-repo="car" alt="Car photo"/>')
                            .attr('src', racer.carphoto)))
            .append($("<div/>")
                    .attr('id', 'car-name-' + racer.racerid)
                    .addClass('carname hidden')
                    .text(racer.carname)));

  tr.append($('<td class="sort-car-number"/>')
            .attr('data-car-number', racer.carnumber)
            .attr('id', 'car-number-' + racer.racerid)
            .text(racer.carnumber));

  var checkin = $('<td class="checkin-status"/>').appendTo(tr);
  checkin.append('<br/>');
  checkin.append($('<input type="checkbox" class="flipswitch"/>')
                 .attr('id', 'passed-' + racer.racerid)
                 .attr('name', 'passed-' + racer.racerid)
                 .prop('checked', racer.passed)
                 .attr('data-on-text', 'Yes')
                 .attr('data-off-text', 'No')
                 // prop onchange doesn't seem to allow a string, but attr does
                 .attr('onchange', 'handlechange_passed(this, event)'));
  if (racer.scheduled) {
    if (racer.passed) {
      checkin.append(' Racing!');
    } else {
      checkin.append(' Scheduled but not passed');
    }
  } else if (racer.denscheduled) {
    // denscheduled means their racing group has a schedule
    checkin.append(' Late!');
  }

  if (xbs) {
    tr.append($('<td/>')
              .append($('<label/>')
                      .attr('for', 'xbs-' + racer.racerid)
                      .text(xbs + '?'))
              .append('<br/>')
              .append($('<input type="checkbox" class="flipswitch"/>')
                      .attr('name', 'xbs-' + racer.racerid)
                      .prop('checked', racer.xbs)
                      .attr('data-on-text', 'Yes')
                      .attr('data-off-text', 'No')
                      .attr('onchange', 'handlechange_xbs(this);')));
  }

  return tr;
}

function add_table_row(tbody, racer, xbs) {
  return make_table_row(racer, xbs).appendTo($(tbody));
}
