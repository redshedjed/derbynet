// Assumes ajax-failure.inc has already established a global ajax error handler

// KioskPoller.start(address, kiosk_page) starts the polling loop; see inc/kiosk-poller.inc
//
// On each cycle, KioskPoller.param_callback gets invoked with the current param
// string; parameter-aware kiosk pages should assign KioskPoller.param_callback
// to track parameter changes.

var KioskPoller = (function(KioskPoller) {

  KioskPoller.param_callback = function(parameters) {
    // console.log("Params: " + param_string);
  };

  // A page with work it mustn't lose (a photo stand with photos still to
  // upload) can return false here to hold off a reload; the poller asks again
  // on its next round.
  KioskPoller.can_reload = function() {
    return true;
  };

  // ---------------- Wi-Fi QR codes in the corner ----------------
  // A kiosk with "Show Wi-Fi QR codes" ticked (js/kiosk-parameters.js) shows
  // the Join Wi-Fi kiosk's two codes, small, at the bottom right: join the
  // visitor Wi-Fi, then open DerbyNet.  The codes come with the page
  // (inc/kiosk-poller.inc) only when the option is on, so turning it on
  // reloads the page.
  var k_wifi_qr_style =
      "#kiosk-wifi-qr { position: fixed; right: 1.5vw; bottom: 1.5vh; z-index: 9000;"
      + " display: flex; gap: 1vw; pointer-events: none; }"
      + "#kiosk-wifi-qr .wq-tile { display: flex; flex-direction: column; align-items: center;"
      + " padding: 1vh 0.8vw; background: #ffffff; color: #1d2433;"
      + " border: max(2px, 0.25vh) solid #d9d6cf; border-radius: max(4px, 0.8vh);"
      + " box-shadow: 0 0.5vh 2vh rgba(0, 0, 0, 0.35);"
      + " font-family: inherit; text-align: center; max-width: 18vh; }"
      + "#kiosk-wifi-qr .wq-qr img, #kiosk-wifi-qr .wq-qr canvas { display: block; }"
      + "#kiosk-wifi-qr .wq-title { margin: 0.6vh 0 0 0; font-size: max(12px, 1.8vh);"
      + " font-weight: 700; line-height: 1.15; }"
      + "#kiosk-wifi-qr .wq-detail { margin: 0.3vh 0 0 0; font-size: max(10px, 1.4vh);"
      + " line-height: 1.2; overflow-wrap: anywhere; }";

  function wifi_qr_tile(title, detail, text, size) {
    var tile = $("<div class='wq-tile'/>");
    var qr = $("<div class='wq-qr'/>").appendTo(tile);
    $("<p class='wq-title'/>").text(title).appendTo(tile);
    if (detail) {
      $("<p class='wq-detail'/>").text(detail).appendTo(tile);
    }
    new QRCode(qr[0], {text: text, width: size, height: size});
    return tile;
  }

  function draw_wifi_qr() {
    var codes = g_kiosk_wifi_codes;
    if ($("#kiosk-wifi-qr").length > 0) {
      return;
    }
    if ($("#kiosk-wifi-qr-style").length == 0) {
      $("<style id='kiosk-wifi-qr-style'/>").text(k_wifi_qr_style).appendTo("head");
    }
    var size = Math.max(90, Math.round(0.14 * $(window).height()));
    var box = $("<div id='kiosk-wifi-qr'/>");
    if (codes.qr) {
      box.append(wifi_qr_tile('Join the Wi-Fi',
                              codes.name + (codes.password ? ' \u00b7 ' + codes.password : ''),
                              codes.qr, size));
    }
    box.append(wifi_qr_tile('Open DerbyNet', '', codes.site, size));
    box.appendTo("body");
  }

  // options: the kiosk's parameters.  from_poll: the options just came from
  // the server (so a reload can fetch the codes)
  KioskPoller.show_wifi_qr = function(options, from_poll) {
    var on = !!(options && options.wifi_qr);
    if (!on) {
      $("#kiosk-wifi-qr").remove();
      return;
    }
    if (typeof g_kiosk_wifi_codes == 'undefined' || !g_kiosk_wifi_codes) {
      if (from_poll && KioskPoller.can_reload()) {
        location.reload();
      }
      return;
    }
    if (typeof QRCode == 'undefined') {
      $.ajax({url: 'js/qrcode.min.js', dataType: 'script', cache: true,
              success: draw_wifi_qr});
    } else {
      draw_wifi_qr();
    }
  };

  // ---------------- The next round, in the other corner ----------------
  // A kiosk with "Show next round" ticked shows, at the bottom left, the next
  // round in the Race Plan and when it starts: its planned time, or a later
  // one if racing is running late (never earlier), with the round racing now
  // above it.  The server works it out (race_plan_next() in
  // inc/json-race-plan.inc); hidden when there's no Race Plan to follow.
  var k_next_round_style =
      "#kiosk-next-round { position: fixed; left: 1.5vw; bottom: 1.5vh; z-index: 9000;"
      + " pointer-events: none; padding: 1.2vh 1.2vw; max-width: 34vw;"
      + " background: #ffffff; color: #1d2433;"
      + " border: max(2px, 0.25vh) solid #d9d6cf; border-radius: max(4px, 0.8vh);"
      + " box-shadow: 0 0.5vh 2vh rgba(0, 0, 0, 0.35); font-family: inherit; }"
      + "#kiosk-next-round p { margin: 0; line-height: 1.2; }"
      + "#kiosk-next-round .nr-label { font-size: max(10px, 1.5vh); font-weight: 700;"
      + " letter-spacing: 0.06em; text-transform: uppercase; color: #5a6270; }"
      + "#kiosk-next-round .nr-name { font-size: max(14px, 2.6vh); font-weight: 700; }"
      + "#kiosk-next-round .nr-time { font-size: max(12px, 2.1vh); margin-top: 0.3vh; }"
      + "#kiosk-next-round .nr-now { font-size: max(11px, 1.7vh); color: #5a6270;"
      + " margin-bottom: 0.8vh; }";

  var g_next_round_timer = null;
  var g_next_round_html = null;

  // 'HH:MM' -> e.g. '2:45 PM', in the kiosk's own way of showing times
  function next_round_clock(hhmm) {
    var p = hhmm.split(':');
    return new Date(2000, 0, 1, Number(p[0]), Number(p[1]))
      .toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  }

  function draw_next_round(info) {
    var html = '';
    if (info && (info.next || info.up_now)) {
      var box = $("<div id='kiosk-next-round'/>");
      if (info.up_now) {
        $("<p class='nr-now'/>").text('Racing now: ' + info.up_now).appendTo(box);
      }
      if (info.next) {
        $("<p class='nr-label'/>").text('Next round').appendTo(box);
        $("<p class='nr-name'/>").text(info.next.name).appendTo(box);
        if (info.next.time) {
          $("<p class='nr-time'/>")
            .text((info.next.late ? 'About ' : 'At ') + next_round_clock(info.next.time))
            .appendTo(box);
        }
      }
      html = box.prop('outerHTML');
    }
    if (html === g_next_round_html) {
      return;
    }
    g_next_round_html = html;
    $("#kiosk-next-round").remove();
    if (html) {
      if ($("#kiosk-next-round-style").length == 0) {
        $("<style id='kiosk-next-round-style'/>").text(k_next_round_style).appendTo("head");
      }
      $("body").append(html);
    }
  }

  function fetch_next_round() {
    $.ajax('action.php',
           {type: 'GET',
            data: {query: 'race-plan.next'},
            success: function(data) {
              if (g_next_round_timer !== null) {
                draw_next_round(data['race-plan-next']);
              }
            }});
  }

  KioskPoller.show_next_round = function(options) {
    var on = !!(options && options.next_round);
    if (!on) {
      if (g_next_round_timer !== null) {
        clearInterval(g_next_round_timer);
        g_next_round_timer = null;
      }
      g_next_round_html = null;
      $("#kiosk-next-round").remove();
      return;
    }
    if (g_next_round_timer === null) {
      g_next_round_timer = setInterval(fetch_next_round, 15000);
      fetch_next_round();
    }
  };

  $(function() {
    if (typeof g_kiosk_options != 'undefined') {
      KioskPoller.show_wifi_qr(g_kiosk_options, false);
      KioskPoller.show_next_round(g_kiosk_options);
    }
  });

  // ---------------- This kiosk's cameras ----------------
  // Reported with each poll, so that when the kiosk is signed in on the Kiosk
  // Dashboard its cameras can be made track cameras (Start, Finish...).

  // The names of this device's cameras: 'Camera 1', 'Camera 2'... until the
  // browser shows their real names, which it does once a camera has been
  // allowed.  If they're hidden, asks for a camera once, so they show (a
  // Raspberry Pi kiosk allows it without asking: see installer/rpi/kiosk.sh).
  var g_device_names = null;  // JSON string, once known
  var g_asked_for_names = false;
  function update_device_names() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      g_device_names = '[]';
      return;
    }
    navigator.mediaDevices.enumerateDevices()
      .then(function(devices) {
        var cameras = devices.filter(function(d) { return d.kind == 'videoinput'; });
        if (cameras.length > 0 && cameras.every(function(c) { return !c.label; })
            && !g_asked_for_names && navigator.mediaDevices.getUserMedia) {
          g_asked_for_names = true;
          return navigator.mediaDevices.getUserMedia({video: true})
            .then(function(stream) {
              stream.getTracks().forEach(function(t) { t.stop(); });
              update_device_names();
            })
            .catch(function() { report(cameras); });
        }
        report(cameras);
      })
      .catch(function() { g_device_names = '[]'; });
    function report(cameras) {
      g_device_names = JSON.stringify(cameras.map(function(c, i) {
        return c.label || ('Camera ' + (i + 1));
      }));
    }
  }

  // A kiosk whose location shows replays, or that streams track cameras,
  // runs inside a layer for them (inc/replay-kiosk.inc).  True if either has
  // changed since this page loaded, so the whole window should reload to add,
  // drop or redo the layer.
  function replay_layer_out_of_date(setting) {
    var framed = window.top !== window;
    var layer = null;
    try {
      layer = framed ? window.top.g_replay_kiosk : null;
    } catch (e) {
    }
    if (framed && !layer) {
      return false;  // e.g., beneath replay.php, which does its own replays
    }
    if (!framed && /[?&]inner=/.test(window.location.search)) {
      return false;  // Asked for without a layer
    }
    var cameras = JSON.stringify(setting.cameras || []);
    if (!layer) {
      return !!setting.replays || cameras != '[]';
    }
    return !!setting.replays != !!layer.replays || cameras != JSON.stringify(layer.cameras || []);
  }

  KioskPoller.start = function(address, kiosk_page) {
    // (A page opened directly with ?page=..., for testing, isn't a kiosk.)
    var report_devices = address && address != 'page-param';
    if (report_devices) {
      update_device_names();
      if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener('devicechange', update_device_names);
      }
    }
    var interval = setInterval(function() {
      var query = {query: 'poll.kiosk', address: address};
      if (report_devices && g_device_names !== null) {
        query.devices = g_device_names;
      }
      $.ajax('action.php',
             {type: 'GET',
              data: query,
              success: function(data) {
                if (data["cease"]) {
                  clearInterval(interval);
                  window.location.href = '../index.php';
                  return;
                }
                var setting = data['kiosk-setting'];
                cancel_ajax_failure();
                $("#kiosk_name").text(setting.name);
                var page = setting.page;
                var needs_reload = page != kiosk_page || setting.reload
                    || replay_layer_out_of_date(setting);
                if (needs_reload && !KioskPoller.can_reload()) {
                  console.log("A reload is due, but this page has work to finish first");
                  KioskPoller.show_wifi_qr(JSON.parse(setting.parameters), true);
                  KioskPoller.show_next_round(JSON.parse(setting.parameters));
                  KioskPoller.param_callback(JSON.parse(setting.parameters));
                  return;
                }
                if (page != kiosk_page) {
                  console.log("Forcing a reload, because page (" + page
                              + ") != current kiosk_page (" + kiosk_page + ")");
                  location.reload(true);
                  return;
                }
	            if (setting.reload) {
                  console.log("Forcing a reload because it was explicitly requested.");
                  location.reload(true);
                  return;
                }
                if (replay_layer_out_of_date(setting)) {
                  console.log("Reloading: this kiosk's replays or track cameras changed");
                  window.top.location.reload();
                  return;
                }
                KioskPoller.show_wifi_qr(JSON.parse(setting.parameters), true);
                KioskPoller.show_next_round(JSON.parse(setting.parameters));
                KioskPoller.param_callback(JSON.parse(setting.parameters));
              }
             });
    }, 5000);
  }

  return KioskPoller;
}(KioskPoller || {}));

