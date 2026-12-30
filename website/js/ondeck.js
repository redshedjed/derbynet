// These globals need to be provided from the context in which this file is loaded:
//
// var g_nlanes
// var g_show_car_photos
// var g_set_nextheat


function handle_row_click(tr) {
  $(tr).toggleClass('exposed');
}

function handle_photo_click(img) {
  $("#photo_view_img").attr('src', $(img).attr('data-img'));
  show_modal("#photo_view_modal", function() {});
}

// The lane header's stripe for each lane color (css/lane-colors.css)
var k_lane_stripe = {blue: '#0000cc', green: '#00c000', orange: '#ff8c00',
                     pink: '#fbc6cf', purple: '#800080', red: '#f00000',
                     yellow: '#f8f800'};

// These globals are computed by repopulate_schedule when the cell sizes are
// calculated.
var g_img_max_width_px;
var g_img_max_height_px;

// Car photos need a lane column at least this wide, and a screen at least
// this tall; otherwise (a phone, mostly) they're left out
var k_min_photo_column_px = 110;
var k_min_photo_screen_px = 500;

// The Race Plan's start time for each round (query.poll's race-plan-starts),
// by roundid, shown in the round titles; null when there's no plan to follow
var g_round_starts = null;

// A time of day, 'HH:MM', the way this browser shows times (e.g. 9:40 AM)
function ondeck_clock(hhmm) {
  var p = hhmm.split(':');
  return new Date(2000, 0, 1, Number(p[0]), Number(p[1]))
    .toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
}

// Fills in a round title's start time (th.divider[data-roundid])
function show_round_start(th) {
  th.find('.round_start').remove();
  var start = g_round_starts && g_round_starts[th.attr('data-roundid')];
  if (!start || !start.time) {
    return;
  }
  var text = start.started ? 'Started ' + ondeck_clock(start.time)
      : (start.late ? 'About ' : 'Starts ') + ondeck_clock(start.time);
  $("<span class='round_start'/>")
    .text(text)
    .toggleClass('started', !!start.started)
    .toggleClass('late', !start.started && !!start.late)
    .attr('title', start.started ? 'When this round started'
          : start.late ? 'Racing is running late: when this round should now start'
          : "This round's planned start")
    .appendTo(th);
}

function update_round_starts(starts) {
  var rounds = starts ? starts['rounds'] : null;
  if (JSON.stringify(rounds) == JSON.stringify(g_round_starts)) {
    return;
  }
  g_round_starts = rounds;
  $("table#schedule th.divider").each(function() { show_round_start($(this)); });
}

function repopulate_schedule(json) {
  var nlanes = g_nlanes;
  var interleaved = json['current-heat']['use_master_sched'];

  var th0_width_vw, th_width_vw;
  // The heat label column is wide enough for its "Now Staging" / "On Deck"
  // tag (css/ondeck.css)
  if (interleaved) {
    th0_width_vw = 5;
    th_width_vw = 12;
  } else {
    th0_width_vw = 0;
    th_width_vw = 11;
  }
  var td_width_vw = (100 - (th0_width_vw + th_width_vw) - 5 /* border */) / (nlanes || 1);
  // Widths are percentages of the table, which fills a kiosk's screen but is
  // narrower on a regular monitor (css/ondeck.css).  Allow a point for the
  // cell's padding when sizing car photos.
  var table_width_px = $("table#schedule").width() || window.innerWidth;
  g_img_max_width_px = table_width_px * ((td_width_vw - 1) / 100);
  // Don't let any super-tall, thin image screw things up completely; limit to
  // 25% of viewport height.
  g_img_max_height_px = window.innerHeight * 25 / 100;
  // No photos where they'd be too small to make out, or would push the
  // heats off a short screen
  $("body").toggleClass('od-no-photos',
                        table_width_px * td_width_vw / 100 < k_min_photo_column_px ||
                        window.innerHeight < k_min_photo_screen_px);

  var rounds_map = {};
  for (var i = 0; i < json['rounds'].length; ++i) {
    rounds_map[json['rounds'][i]['roundid']] = json['rounds'][i];
  }

  function add_byes(row, nbyes) {
    while (nbyes > 0) {
      $("<td class='bye'/>").text("Bye").appendTo(row).css({'width': td_width_vw + '%'});
      --nbyes;
    }
  }

  function car_photo_url(render, elements) {
    return 'photo.php/car/file/' + render + '/' +
      elements['basename'] + '/' + elements['cache-breaker'];
  }

  $("table#schedule tr").remove();
  $("table#schedule thead").remove();
  // The sizing row and the lane numbers go in a thead, so the lane numbers
  // can stay at the top of the screen
  var thead = $("<thead/>").prependTo("table#schedule");

  {
    // The first row sets the column widths, at least on some browsers, so we
    // need an invisible sizing row before the divider
    var sizer = $("<tr style='height: 0; border: none;'/>").appendTo(thead);
    if (interleaved) {
      sizer.append($('<th/>').css({'width': th0_width_vw + '%', 'height': 0}));
    }
    sizer.append($('<th/>').css({'width': th_width_vw + '%', 'height': 0}));
    for (var lane = 0; lane < nlanes; ++lane) {
      sizer.append($('<td/>').css({'width': td_width_vw + '%',
                                   'height': 0,
                                   'padding': 0,
                                   'border': 'none'}));
    }
  }

  {
    // Lane numbers across the top, which stay put while the schedule scrolls,
    // each with a stripe in its lane's color
    var header = $("<tr class='lane_header'/>").appendTo(thead);
    if (interleaved) {
      header.append($('<th/>'));
    }
    header.append($('<th class="lane_label"/>').text('Lane'));
    for (var ln = 1; ln <= nlanes; ++ln) {
      var stripe = k_lane_stripe[g_lane_colors[ln - 1]];
      header.append($('<th class="lane_number"/>')
                    .text(ln)
                    .css(stripe ? {'--lane-stripe': stripe} : {}));
    }
  }

  var rendername = '400x400';  // RENDER_ONDECK

  // roundid and heat of the tr currently under construction
  var roundid = 0;
  var heat = 0;
  var lane = 0;
  var row;
  var rowno = 0;
  var row_has_photos = false;
  var racerids = Array(nlanes).fill(null);
  var prev_racerids = Array(nlanes).fill(null);
  for (var c = 0; c < json['ondeck']['chart'].length; ++c) {
    var cell = json['ondeck']['chart'][c];
    if (cell['roundid'] != roundid || cell['heat'] != heat) {
      if (cell['roundid'] != roundid && !interleaved) {
        var divider = $("<th class='divider'/>")
            .attr('colspan', nlanes + 1)
            .attr('data-roundid', cell['roundid'])
            .append($("<span class='round_name'/>").text(rounds_map[cell['roundid']]['name']));
        $("<tr/>").appendTo('table#schedule').append(divider);
        show_round_start(divider);
      }
      if (row) {
        add_byes(row, nlanes - lane);
        row.toggleClass('populated', row_has_photos);
      }
      row = $("<tr/>").appendTo("table#schedule");
      ++rowno;
	  //new heat reset lane count to zero to ensure correct byes are populated
	  lane = 0;
      row_has_photos = false;
      prev_racerids = racerids;
      racerids = Array(nlanes).fill(null);
      row.addClass('heat_row')
         .addClass('d' + (rowno % 2))
        .attr('id', 'heat_' + cell['roundid'] + '_' + cell['heat']);
      var row_label = "Heat " + cell['heat'];
      if (interleaved) {
        row_label = rounds_map[cell['roundid']]['name'] + ', ' + row_label;
        $("<th class='masterheat'/>").text(cell['masterheat'])
          .css({'width': th0_width_vw + '%'})
          .appendTo(row);
      }
      // "Heat " is its own span so narrow screens can show just the number
      $("<th/>")
        .append($("<span class='heat_word'/>")
                .text(row_label.substring(0, row_label.length - String(cell['heat']).length)))
        .append(document.createTextNode(cell['heat']))
        // Its text (Now Staging, On Deck, Finished) comes from the row's class
        .append($("<span class='stage_tag'/>"))
        .css({'width': th_width_vw + '%'})
        .appendTo(row);
      roundid = cell['roundid'];
      heat = cell['heat'];
    } 
    add_byes(row, cell['lane'] - 1 - lane);

    var td = $("<td class='chart'/>").appendTo(row).css({'width': td_width_vw + '%'});
    td.addClass('lane_' + cell['lane'])
      .addClass('resultid_' + cell['resultid'])
      .addClass(g_lane_colors[cell['lane'] - 1] + '_column_color');
    if (prev_racerids.indexOf(cell['racerid']) >= 0) {
      td.addClass('in_prev');
    }
    racerids[cell['lane']] = cell['racerid'];
    if (cell['result']) {
      row.addClass('finished');
    }
    td.append($('<div/>').addClass('car').text(cell['carnumber']))
      .append($('<div/>').addClass('racer').text(cell['name']))
      .append($('<div/>').addClass('time').text(cell['result'].substring(1))
              .css('display', cell['result'] ? 'block' : 'none'));

    var photo_div = $("<div/>").addClass('ondeck_photo').appendTo(td);
    if (g_show_car_photos && cell['carphoto']) {
      photo_div
        .append($("<img class='kiosk-photo'/>")
                .attr('src', car_photo_url(rendername, cell['carphoto']))
                .attr('data-img', car_photo_url('work', cell['carphoto']))
                .on('click', function() { handle_photo_click(this); })
                .on('load', function() {
                  var row_photo_divs = $(this).closest('tr').find('div.ondeck_photo');
                  // On load, adjust all the div.ondeck_photo in the row to be
                  // the same height.  These are only intended for visible
                  // images; animate_next_heat will cancel these handlers to
                  // avoid the risk they'll screw up the animation (even though
                  // images loaded from cache typically don't fire the load
                  // handler).
                  var max_height = 0;
                  row_photo_divs.each(function() {
                    max_height = Math.max(max_height, $(this).height());
                  });
                  row_photo_divs.css({height: max_height});
                  // The row just got taller: keep On Deck on the screen
                  rescroll_soon();
                })
                .css({'max-width': g_img_max_width_px + 'px',
                      'max-height' : g_img_max_height_px + 'px'}));
      row_has_photos = true;
    }
    lane = cell['lane'];
  }

  if (row) {
    add_byes(row, nlanes - lane);
    row.toggleClass('populated', row_has_photos);
  }

  $("table#schedule tr#heat_" + json['current-heat']['roundid'] +
    '_' + json['current-heat']['heat']).addClass('curheat');

  if (json['ondeck']['next'] && g_set_nextheat) {
    $("table#schedule tr#heat_" + json['ondeck']['next']['roundid'] +
      '_' + json['ondeck']['next']['heat']).addClass('nextheat');
  }

  mark_heat_winners(json['ondeck']['chart']);
}

function preload_images_for_tallest_aspect(imgs_jquery, ondone) {
  var max_aspect = 0;
  var n_waiting = 0;

  imgs_jquery.each(function(i, elt) {
    var image = new Image();
    image.onload = function() {
      --n_waiting;
      if (image.width != 0) {
        max_aspect = Math.max(max_aspect, image.height / image.width);
      }
      image.remove();
      if (n_waiting <= 0) {
        ondone(max_aspect);
      }
    };
    image.src = $(elt).attr('src');
  });
}

function animate_next_heat() {
  var curheat = $(".curheat");
  var nextheat = $(".nextheat");
  var nextnext = $("tr.nextheat").next();
  var duration = 3000;  // ms.

  // Height of a div.time when it's shown.  css says font-size 32px and
  // line-height 1.3 gives 41.6, which the browser rounds down to 41px.  We
  // animate div.time height from 0 to this value when exposing the time.
  var time_height_px = 41;

  // Cancel img load handlers added by repopulate_schedule that might compete
  // with the animation for showing the nextnext row.
  nextnext.find('img').off('load');

  var nextnext_tallest_aspect = 0;
  preload_images_for_tallest_aspect(nextnext.find('img'),
                                    function(aspect) { nextnext_tallest_aspect = aspect; });
  
  // Animated text overlay
  var over = $("<div/>").appendTo('body');

  // Promises would be cleaner, but won't work on older browsers, and it's
  // important to be able to run the on-deck page on old tablets or what have
  // you.
  function phase1() {
    if (curheat.length == 0) {
      return;
    }
    // For each cell in the the just-completed heat, shrink the car photo to
    // zero height, open room for the recorded heat time, and shrink the borders
    // to 1px.  While that's happening, slide a "Just Finished" message across
    // the row, adjusting the overlay font size as the row is changing.
    //
    // Also adjust the nextheat row's border, in anticipation of it becoming the
    // current heat.
    $(".curheat .time")
      .css({'height': '0', 'display': 'block'})
      .animate({'height': time_height_px + 'px'},
               {'duration': duration});
    $(".curheat .ondeck_photo")
      .animate({'height': '0'},
               {'duration': duration,
                'complete': function() {
                  $(".curheat .ondeck_photo").css('display', 'none');
                  $(".curheat").addClass('finished').removeClass('curheat');
                }});
    // (The rows' outlines follow their classes, css/ondeck.css)

    var photo_height_px = 0;
    curheat.find('img').each(function() {
      photo_height_px = Math.max(photo_height_px, $(this).height());
    });
    var curheat_height_after = curheat.outerHeight() + time_height_px -
        (curheat.hasClass('populated') ? photo_height_px : 0);
    over.text('Just Finished')
        .css({position: 'absolute',
              'background': 'transparent',
              'font-size': (curheat.outerHeight() * 0.75) + 'px',
              'text-align': 'center',
              'width': curheat.outerWidth(),
              'height': curheat.outerHeight(),
              'text-align': 'left',
              'left': curheat.outerWidth(),
              'top': curheat.offset().top,
             })
        .animate({'height': curheat_height_after,
                  'font-size': curheat_height_after * 0.75,
                  'left': -500,
                 },
                 {'duration': duration,
                  'complete': function() { phase2(); }
                 });
  }

  function phase2() {
    // Switch nextheat to current heat, and fly a "Now Staging" message over the
    // row.  Meanwhile, open the populated ondeck_photo divs to their final height
    curheat.addClass('finished').removeClass('curheat');
    if (nextheat.length == 0) {
      nextheat = curheat.next();
    }
    // If .nextheat wasn't assigned, then there was no animation adding its border
    nextheat.removeClass('nextheat').addClass('curheat');

    // Place the overlay text over the nextheat row.
    // nextheat won't change height (it's already opened)
    over.text('Now Staging')
      .css(nextheat.offset())
      .css({'font-size': (nextheat.outerHeight() * 0.75) + 'px',
            'width': nextheat.outerWidth(),
            'height': nextheat.outerHeight(),
            'left': nextheat.outerWidth()
           })
      .animate({'left': -500},
               {'duration': duration,
                'complete': function() { over.remove(); },
               });

    if (nextnext.length != 0 && nextnext.hasClass('populated')) {
      var div_height = Math.min(nextnext_tallest_aspect * g_img_max_width_px, g_img_max_height_px);
      var completed_one = false;
      nextnext.find("div.ondeck_photo")
        .css({'display': 'block',
              'height': 0})
        .animate({'height': div_height},
                 {'duration': duration,
                  'complete': function() {
                    if (completed_one) {
                      return;
                    }
                    completed_one = true;
                    phase3();
                  }
                 });
    } else {
      phase3();
    }
  }

  function phase3() {
    nextnext.addClass('nextheat');
    scroll_to_current_heat();
  }

  phase1();
}


// Outlines the winner of each finished heat: the lane that placed first, or,
// if the timer didn't report places, the fastest time.  (Ties are all
// outlined.)
function mark_heat_winners(chart) {
  var heats = {};
  for (var i = 0; i < chart.length; ++i) {
    var c = chart[i];
    if (!c['result']) continue;
    var key = c['roundid'] + '_' + c['heat'];
    (heats[key] = heats[key] || []).push(c);
  }
  $("table#schedule td.heat_winner").removeClass('heat_winner');
  for (var key in heats) {
    var cells = heats[key];
    var winners = cells.filter(function(c) { return c['place'] == 1; });
    if (winners.length == 0) {
      var best = Math.min.apply(null, cells.map(function(c) {
        return parseFloat(c['result'].substring(1));
      }));
      winners = cells.filter(function(c) {
        return parseFloat(c['result'].substring(1)) == best;
      });
    }
    for (var w = 0; w < winners.length; ++w) {
      $("table#schedule td.resultid_" + winners[w]['resultid']).addClass('heat_winner');
    }
  }
}

function update_schedule(json, current_heat, next_heat) {
  if (current_heat &&
      json['current-heat']['use_master_sched'] == current_heat['use_master_sched'] &&
      json['current-heat']['roundid'] == current_heat['roundid'] &&
      json['current-heat']['heat'] == current_heat['heat'] &&
      json['ondeck']['chart'].length == $("table#schedule td.chart").length) {
    // No change, do nothing
  } else if (next_heat &&
             json['current-heat']['roundid'] == next_heat['roundid'] &&
             json['current-heat']['heat'] == next_heat['heat']) {
    // Populate the results for the just-completed heat.
    var cur_roundid = current_heat['roundid'];
    var cur_heat = current_heat['heat'];
    var chart = json['ondeck']['chart'];
    for (var res = 0; res < chart.length; ++res) {
      if (chart[res]['roundid'] == cur_roundid &&
          chart[res]['heat'] == cur_heat) {
        $(".curheat .resultid_" + chart[res]['resultid'] + " .time")
          .text(chart[res]['result'].substring(1))
          .css('display', chart[res]['result'] ? 'block' : 'none');
      }
    }
    mark_heat_winners(chart);
    animate_next_heat();
  } else {
    repopulate_schedule(json);
    scroll_to_current_heat();
  }
}

// Scrolls so the crew sees the last few finished heats (with their times),
// then Now Staging and On Deck, just under the lane numbers.  Fewer finished
// heats show if they'd push On Deck off the screen.
// Photos arriving change the rows' heights; scroll again once they settle
var g_rescroll_timer = null;
function rescroll_soon() {
  clearTimeout(g_rescroll_timer);
  g_rescroll_timer = setTimeout(scroll_to_current_heat, 300);
}

// On a kiosk the schedule keeps itself scrolled to the heats racing now.  On
// a phone or a monitor it scrolls there once, when the page opens, and after
// that it's left where the viewer puts it.
var g_auto_scroll_done = false;
function auto_scroll_allowed() {
  return $("body").hasClass('as-kiosk') || !g_auto_scroll_done;
}

function scroll_to_current_heat() {
  if (!auto_scroll_allowed()) {
    return;
  }
  var curheat = $(".curheat");
  var nextheat = $(".nextheat");
  if (nextheat.length == 0) {
    nextheat = curheat;
  }
  if (curheat.length == 0) {
    return;
  }
  var header_height = $("tr.lane_header").outerHeight() || 0;
  var room = $(window).height() - header_height;
  var bottom = nextheat[0].getBoundingClientRect().bottom;
  var before = curheat.prevAll("tr.heat_row");
  var first = curheat;
  for (var k = Math.min(3, before.length); k > 0; --k) {
    var candidate = before.eq(k - 1);
    if (bottom - candidate[0].getBoundingClientRect().top <= room) {
      first = candidate;
      break;
    }
  }
  // A round title just above the first row shows too
  var prev = first.prev();
  if (prev.find("th.divider").length > 0) {
    first = prev;
  }
  $("html, body").animate(
    {'scrollTop': Math.max(0, window.scrollY + first[0].getBoundingClientRect().top
                              - header_height)},
    {'duration': 1000});
  if (!$("body").hasClass('as-kiosk')) {
    // Photos still loading may move the rows a little: allow their rescroll
    // for a moment, then leave the scrolling to the viewer
    setTimeout(function() { g_auto_scroll_done = true; }, 2500);
  }
}

// Touching or scrolling stops any scroll that's under way, and ends the
// first-load scroll on a phone or monitor
$(window).on('wheel touchstart keydown', function() {
  $("html, body").stop(true);
  if (!$("body").hasClass('as-kiosk')) {
    g_auto_scroll_done = true;
  }
});

var g_resized = true;

$(function() {
  // Whenever an interval comes around and we're still processing the last one,
  // just skip a cycle.
  var running = false;
  var current_heat;
  var next_heat;
  var interval;
  // The round start times take more work for the server, and change slowly:
  // ask for them every 15th poll (and the first)
  var npolls = 0;

  function poll_for_chart() {
    if (!running) {
      running = true;
      var values = 'ondeck,rounds,current-heat,current-reschedule';
      if (npolls++ % 15 == 0) {
        values += ',race-plan-starts';
      }
      $.ajax('action.php',
             {type: 'GET',
              data: {query: 'poll',
                     values: values},
              success: function(json) {
                try {
                  if (json.hasOwnProperty('race-plan-starts')) {
                    update_round_starts(json['race-plan-starts']);
                  }
                  if (g_resized) {
                    if (json["cease"]) {
                      clearInterval(interval);
                      window.location.href = '../index.php';
                      return;
                    }
                    g_resized = false;
                    repopulate_schedule(json);
                    current_heat = json['current-heat'];
                    next_heat = json['ondeck']['next'];
                    scroll_to_current_heat();
                  } else {
                    update_schedule(json, current_heat, next_heat);
                  }
                  current_heat = json['current-heat'];
                  next_heat = json['ondeck']['next'];
                } finally {
                  running = false;
                }
              },
              error: function(jqxhr, ajaxSettings, thrownError) {
                running = false;  // Keep trying
                console.log('error from poll_for_chart:', jqxhr, ajaxSettings, thrownError);
              }
             });
    }
  }
  interval = setInterval(poll_for_chart, 1000);
  poll_for_chart();
});

// Redraw for a new width.  (A phone's address bar showing and hiding as the
// page scrolls changes only the height: that's no reason to redraw, and
// redrawing would scroll the page back.)
var g_last_width = window.innerWidth;
$(window).on('resize', function() {
  if (window.innerWidth != g_last_width || $("body").hasClass("as-kiosk")) {
    g_last_width = window.innerWidth;
    g_resized = true;
  }
});

