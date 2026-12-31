$(function() {
  $.ajaxSetup({cache: false,
               headers: { 'cache-control': 'no-cache' }});
});

// Riding out a lost connection.  A request that gets no answer at all (status
// 0: the name didn't resolve, Wi-Fi dropped, the server was restarting) isn't
// an error worth a pop-up: pages poll every few seconds, so the next poll is
// the retry.  After a few misses in a row, a small "Reconnecting" note says so,
// and it goes away by itself at the first answer.  Something the user pressed
// shows the note at once, since it may not have gone through.  Kiosks, which
// the audience sees, say nothing and keep retrying.
var ConnectionWatch = {
  misses: 0,
  leaving: false,
  MISSES_BEFORE_NOTE: 3,

  // True for a request that got no answer (not one we cancelled ourselves).
  is_lost: function(jqxhr) {
    return jqxhr.status == 0 && jqxhr.statusText != 'abort'
      && !ConnectionWatch.leaving;
  },

  is_kiosk: function() {
    return typeof KioskPoller != 'undefined';
  },

  note: function(text) {
    if (ConnectionWatch.is_kiosk()) return;
    var div = $('#connection-note');
    if (div.length == 0) {
      div = $('<div id="connection-note" role="status"></div>')
        .css({position: 'fixed', left: '50%', bottom: '1em', transform: 'translateX(-50%)',
              zIndex: 10000, maxWidth: 'calc(100vw - 2em)', boxSizing: 'border-box',
              padding: '0.6em 1.2em', borderRadius: '999px',
              background: 'var(--color-warning-bg, #FFF4CC)', color: 'var(--color-warning, #5C4400)',
              border: '1px solid var(--color-gold, #E0C060)',
              boxShadow: '0 2px 8px rgba(0,0,0,0.2)', fontSize: '1rem', textAlign: 'center'})
        .appendTo('body');
    }
    div.text(text).show();
  },

  failed: function(jqxhr, settings) {
    ConnectionWatch.misses++;
    var pressed = settings && settings.type && settings.type.toUpperCase() == 'POST';
    if (pressed) {
      ConnectionWatch.note("Couldn't reach the server, so that may not have gone through."
                           + "  Reconnecting\u2026");
    } else if (ConnectionWatch.misses >= ConnectionWatch.MISSES_BEFORE_NOTE
               && !$('#connection-note').is(':visible')) {
      ConnectionWatch.note("Reconnecting to the server\u2026");
    }
  },

  answered: function() {
    ConnectionWatch.misses = 0;
    $('#connection-note').hide();
  },
};

$(window).on('beforeunload', function() { ConnectionWatch.leaving = true; });

$(document).ajaxError(function(event, jqxhr, settings) {
  if (ConnectionWatch.is_lost(jqxhr)) ConnectionWatch.failed(jqxhr, settings);
});
// Any answer, even an error from the server, means we're connected.
$(document).ajaxComplete(function(event, jqxhr) {
  if (jqxhr.status != 0) ConnectionWatch.answered();
});
