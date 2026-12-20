var g_clock_worker;
if (window.Worker) {
  g_clock_worker = new Worker('js/timer/clock-worker.js');
  g_clock_worker.onmessage = function(e) {
    var key = e.data.shift();
    switch (key) {
    case 'HEARTBEAT':
      g_host_poller && g_host_poller.heartbeat();
      break;
    case 'POLL_TIMER':
      g_timer_proxy && g_timer_proxy.poll_once();
      break;
    case 'EVENT':
      var event = e.data[0];
      var args = e.data[1];
      TimerEvent.handleEvent(event, args);
      break;
    case 'LOGGER':
      g_logger && g_logger.poll();
      break;
    default:
      console.error('Unrecognized message from clock-worker', key, e.data);
    }
  }
} else {
  // Insurance: don't crash if browser doesn't support web worker
  //  (but it won't support web serial api)
  g_clock_worker = {postMessage: function(data) { console.error('web workers not supported:', data); }};
}

$(function() {
  var profiles = all_profiles();
  for (var i = 0; i < profiles.length; ++i) {
    $("#profiles-list").append($("<li/>").text(profiles[i].name)
                               .toggleClass('undiscoverable', !profiles[i]?.prober)
                               .on('click', on_user_profile_selection));
  }
});

$(function() {
  try {
    // Once per second, broadcast a "timer is alive" message, so other tabs/windows won't
    // try to open a second instance or refresh this one.
    const bc = new BroadcastChannel('timer-alive');
    setInterval(function() {
      bc.postMessage({alive: true});
    }, 1000);

    // We can try to bring our window to the front, but it mostly doesn't work.
    const bc_focus = new BroadcastChannel('timer-focus');
    bc_focus.onmessage = function(ev) { window.focus(); }
  } catch (ex) {
    // BroadcastMessage isn't supported on all browsers
  }
});

var g_timer_proxy;

var g_ports = [];

$(function() {
  console.log('Starting initial action');
  if (!('serial' in navigator)) {
    if (!window.isSecureContext) {
      var link = "https://" + window.location.hostname + window.location.pathname;
      $("#no-serial-api-http p a").prop('href', link).text(link);
      $("#no-serial-api-http").removeClass('hidden');
    } else {
      $("#no-serial-api").removeClass('hidden');
    }
    show_modal("#no-serial-api-modal");
  } else {
    setTimeout(async function() {
      console.log('timeout upon entry: calling getPorts()');

      g_ports = await navigator.serial.getPorts();
      update_ports_list();

      if (g_ports.length == 0) {
        // Display a modal, asking for a user gesture
        show_modal("#need-gesture-modal");
      } else {
        on_scan_click();
      }
    }, 1000);
  }
});

// This is the handler for the button in the #need-gesture-modal, offered when
// there's nothing we can do until the user makes some gesture.
function on_gesture_click() {
  close_modal("#need-gesture-modal");
  on_scan_click();
}


function on_user_port_selection(event) {
  // "this" is the <li> clicked
  g_prober.user_chosen_port = $(this).index();
  $(this).siblings().removeClass('user-chosen');
  $(this).addClass('user-chosen');
}

function on_user_profile_selection(event) {
  g_prober.user_chosen_profile = $(this).index();
  $(this).siblings().removeClass('user-chosen');
  $(this).addClass('user-chosen');
}

async function request_new_port() {
  await new Promise((resolve, reject) => {
    $("#second_modal_background").fadeTo(200, 0.75, function() { resolve(1); });
  });
  try {
    // Ask the user to pick a port
    await navigator.serial.requestPort().catch((e) => {});
    g_ports = await navigator.serial.getPorts();
  } finally {
    $("#second_modal_background").fadeOut(200);
  }
}

// "New Port" button
async function on_new_port_click() {
  // The "New Port" button forcibly requests a new port even if there are other
  // ports available, so the user gets the chance to choose
  await request_new_port();
  update_ports_list();
  TimerProxy.destroy();  // In case there was a connection already established
  g_logger.internal_msg('"New Port" button clicked');
  g_prober.probe_until_found();
}

// Updates the #ports-list <ul> with the current list of g_ports ports
async function update_ports_list() {
  g_ports.sort((p1, p2) => {
    return (p1.getInfo()?.usbProductId || -1) -
      (p2.getInfo()?.usbProductId || -1);
  });

  $("#ports-list li").slice(g_ports.length).remove();
  while ($("#ports-list li").length < g_ports.length) {
    // If ports have been added, the old ports may not be in the same positions,
    // so clear the CSS classes to avoid misleading UI.
    $("#ports-list li").removeClass('trouble probing chosen');
    $("#ports-list").append($("<li/>")
                            .on('click', on_user_port_selection));
  }
  for (var i = 0; i < g_ports.length; ++i) {
    var info = g_ports[i].getInfo();
    var label;
    if (info.hasOwnProperty('usbProductId')) {
      label = 'USB device ' +
        info.usbVendorId.toString(16).padStart(4, '0') + '/' +
        info.usbProductId.toString(16).padStart(4, '0');
    } else {
      label = 'Built-in port';
    }
    $("#ports-list li").eq(i).text(label);
  }
}

function handle_timer_settings_button() {
  render_timer_settings($("#timer-settings-details"), Flag._all_flags,
                        g_timer_proxy?.profile?.name, on_flag_change);
  flipswitch($("#timer-settings-modal").find("input[type='checkbox']"));
  show_modal("#timer-settings-modal")
}

// Called by website/js/timer-settings.js when the user changes a setting.  The
// settings belong to this page, so a change takes effect at once.  The server
// saves it, and sends it back the next time this page (or a headless timer)
// starts.
function on_flag_change(input, value, revert) {
  var flag = Flag.find(input.attr('data-flag'));
  flag.assign(value);
  var status = setting_status_for(input);
  var unsaved = function() { show_setting_status(status, "problem", SETTING_UNSAVED); };
  $.ajax('action.php',
         {type: 'POST',
          data: {action: 'timer.assign-flag',
                 flag: flag.name,
                 value: value},
          success: function(data) {
            if (data?.outcome?.summary == 'success' && data.saved) {
              show_setting_status(status, "applied", "\u2713 Applied");
            } else {
              unsaved();
            }
          },
          error: unsaved});
  if (g_host_poller) {
    Flag.sendFlagsMessage(g_host_poller);
  }
}

$(function() {
  var isOpen = false;
  TimerEvent.register({
    onEvent: function(event, args) {
      switch (event) {
      case 'GATE_OPEN':
        if (isOpen) return;
        isOpen = true;
        break;
      case 'GATE_CLOSED':
        if (!isOpen) return
        isOpen = false;
        break;
      case 'LOST_CONNECTION':
        console.log('Handling LOST_CONNECTION event.');
        g_logger.internal_msg('Handling LOST_CONNECTION event.');
        $("#probe-button").prop('disabled', false);
        setTimeout(async function() {
          // TODO This conditional teardown call doesn't seem to happen.
          // Fortunately TimerProxy unregisters itself now, upon receiving a
          // LOST_CONNECTION event.
          TimerProxy.destroy();
          // issue#187: after a lost connection, the timer proxy et al are
          // still registered for events, and will duplicate the effect of the
          // new timer proxy unless torn down.
          console.log('Starting probe after lost connection');
          await g_prober.probe_until_found();
          console.log('Probe complete: g_timer_proxy=', g_timer_proxy);
        }, 0);
        break;
      }
      console.log('onEvent: ' + event + ' ' + (args || []).join(','));
    }
  });
});

// The "Scan" button
async function on_scan_click() {
  g_logger.internal_msg('SCAN button clicked.');
  g_prober.probe_until_found();
}
