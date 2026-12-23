var g_timer_last_heard_from = 0;

try {
  const bc = new BroadcastChannel('timer-alive');

  bc.onmessage = function(ev) {
    g_timer_last_heard_from = Date.now();
  }
} catch (e) {
  console.log('timer-alive broadcast channel not available.');
}


function is_timer_alive() {
  return (Date.now() - g_timer_last_heard_from) < 1500;
}

// Either open a new window for timer, or bring an existing one to the fore
function open_timer_window() {
  if (is_timer_alive()) {
    console.log('Timer is already alive');
    var focus = new BroadcastChannel('timer-focus');
    focus.postMessage({focus: true});
    focus.close();
  } else {
    // Over plain http the page can't reach the timer's USB port (browsers allow
    // it only on a secure connection), so use https, which DerbyNet's Pi and
    // Docker installs serve.  localhost counts as secure already.
    var url = 'timer.php';
    if (location.protocol == 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
      url = 'https://' + location.hostname + location.pathname.replace(/[^\/]*$/, '') + url;
    }
    window.open(url, 'timer3',
                'menubar=off,toolbar=off,height=800,width=400,location=off');
  }
  return false;
}
