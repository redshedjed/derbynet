'use strict';

// The lanes table: a row per lane.  (The number of lanes, and whether they're
// numbered in reverse, are set on the Settings page.)
function on_lane_count_change() {
  var nlanes = $("#n-lanes").val();
  var mask = $("#unused-lane-mask").val();
  $("table#lanes tr.lane").remove();
  if (nlanes <= 0) {
    nlanes = 1;
  }
  for (var i = 0; i < nlanes; ++i) {
    var bit = 1 << i;
    $("table#lanes").append(
      $("<tr class='lane' data-lane='" + (i + 1) + "'></tr>")
        .append("<td>" + (i + 1) + "</td>")
        .append($("<td data-bit='" + bit + "'></td>")
                .append($("<img src='img/car-60.png'/>").toggleClass('hidden', (mask & bit) != 0)))
        .append("<td class='time'></td>")
        .append("<td class='place'></td>"));
  }

  // In case the lane count decreased, clear any higher-order bits as they're no
  // longer meaningful
  $("#unused-lane-mask").val(mask & ~(-1 << nlanes));
  
  $("table#lanes td[data-bit]").on('click', on_mask_click);
}

$(function() {
  on_lane_count_change();
});

// timer-test.php#settings opens the Timer Settings window straight away
$(function() {
  if (window.location.hash == '#settings') {
    handle_timer_settings_button();
  }
});

function handle_start_race_button() {
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'timer.remote-start'}
         });
}

function show_mask() {
  var nlanes = $("#n-lanes").val();
  if (nlanes <= 0) {
    nlanes = 1;
  }
  var mask = $("#unused-lane-mask").val();
  for (var i = 0; i < nlanes; ++i) {
    var bit = 1 << i;
    // (mask & bit) is 1 if the lane is unused
    $("table#lanes td[data-bit=" + bit + "] img")
      .toggleClass('hidden', (mask & bit) != 0);
  }
}
$(function() { show_mask(); });

function on_mask_click(event) {
  var mask = $("#unused-lane-mask").val();
  var target = $(event.currentTarget);
  var bit = target.attr('data-bit');

  mask ^= bit;
  target.find('img').toggleClass('hidden', (mask & bit) != 0);

  $("#unused-lane-mask").val(mask);

  $.ajax("action.php",
         {type: 'POST',
          data: {action: 'timer.test',
                 'tt-mask': mask}
         });
}

function on_testing_change(event, synthetic) {
  if (!synthetic) {
    $.ajax('action.php',
           {type: 'POST',
            data: {action: 'timer.test',
                   'test-mode': $("#test-mode").is(':checked') ? 1 : 0,
                  },
           });
  }
}
$(function() { $("#test-mode").on('change', on_testing_change); });

function on_send_log_change(event) {
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'settings.write',
                 'timer-send-logs': $("#timer-send-logs").is(':checked') ? 1 : 0,
                },
         });
}
$(function() { $("#timer-send-logs").on('change', on_send_log_change); });

function is_in_testing_mode(current) {
  if (! current) {
    return false;
  }
  return current.roundid == -100 &&
    current["now_racing"];
}
function update_testing_mode(current) {
  var should_be_checked = is_in_testing_mode(current);
  if ($("#test-mode").is(':checked') != should_be_checked) {
    $("#test-mode").prop('checked', should_be_checked);
    $("#test-mode").trigger('change', /*synthetic*/true);
  }
}

function update_timer_summary(tstate, details, current) {
  $("#timer_status_text").text(tstate.message);
  $("#timer_summary_icon").attr('src', tstate.icon);
  $("#start_race_button_div").toggleClass('hidden',
                                          !is_in_testing_mode(current) ||
                                          !tstate["remote-start"]);
  // Offer the fake timer only if no other timer is connected.
  $("#fake_timer_div").toggleClass('hidden', tstate.state != "1");
}

function update_timer_details(details) {
  $("#timer-details").empty();
  if (details.human) {
    $("<p></p>").text(details.human).appendTo($("#timer-details"));
  } else if (details.type) {
    $("<p></p>").text(details.type).appendTo($("#timer-details"));
  }
  if (details.ident) {
    $("<p></p>").text(details.ident).appendTo($("#timer-details"));
  }
  if (details.options) {
    $("<p></p>").text(details.options).appendTo($("#timer-details"));
  }
}

$(function() {
  var heat_showing = -1;
  var poll_interval = setInterval(function() {
    $.ajax('action.php',
           {type: 'GET',
            data: {query: 'poll.timer.test'},
            success: function(data) {
              if (data["cease"]) {
                clearInterval(poll_interval);
                window.location.href = '../index.php';
                return;
              }
              var tstate = data["timer-state"];
              var current = data["current-heat"];
              var details = data["timer-details"];
              update_timer_summary(tstate, details, current);
              update_timer_details(details);
              if (data.tt.heat != heat_showing) {
                $("table#lanes td.time, table#lanes td.place").text("");
                heat_showing = data.tt.heat;
              }
              update_testing_mode(current);
              $("#unused-lane-mask").val(data.tt.mask);
              show_mask();

              var tt = data.tt.results;
              for (var i = 0; i < tt.length; ++i) {
                var lane = tt[i].lane;
                if (tt[i].hasOwnProperty('time')) {
                  $("table#lanes tr.lane[data-lane=" + lane + "] td.time").text(tt[i].time);
                }
                if (tt[i].hasOwnProperty('place')) {
                  $("table#lanes tr.lane[data-lane=" + lane + "] td.place").text(tt[i].place);
                }
              }
            }
           });
  }, 500);
});


function poll_for_timer_log(seek, timeout) {
  $.ajax('action.php',
         {type: 'GET',
          data: {query: 'timer.log',
                 seek: seek},
          success: function(data) {
            if (data.hasOwnProperty('outcome')) {
              console.log(data);
            }
            if (data.hasOwnProperty('log-file-name')) {
              $("#log-location").text(data['log-file-name']);
            }
            if (data.hasOwnProperty('file-data')) {
              $("#log_text").append(document.createTextNode(data['file-data']));
              $("#log_container").scrollTop($("#log_container").scrollTop()
                                            + $("#log_text")[0].getBoundingClientRect().bottom
                                            - $("#log_container").height());
              timeout = 50;
            } else {
              timeout = 2 * timeout;
              if (timeout > 1000) {
                timeout = 1000;
              }
            }

            if (data.hasOwnProperty('file-size')) {
              seek = data['file-size'];
            } else {
              seek = 0;
            }
            setTimeout(function() { poll_for_timer_log(seek, timeout); }, timeout);
          }
         });
}

function on_resize() {
  $("#log_container").height($(window).height() -
                             $("#log_container")[0].getBoundingClientRect().top - 15);
}

$(function() {
    $("#log-setting-form input").on('change', function(e) {
        $.ajax("action.php",
               {type: 'POST',
                data: $("#log-setting-form").serialize()});
    });

  on_resize();
  $(window).on("resize", on_resize);

  poll_for_timer_log(0, 50);
  });
