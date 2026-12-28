// The Race Plan card on the Race Dashboard: each planned round with its
// planned and actual times, how far it's got, and whether the day is running
// ahead of or behind the plan.  View only: racing is from the Rounds list, or
// Start Race Plan; editing is on the Race Plan page.

// 'YYYY-MM-DD HH:MM:SS' or 'HH:MM' -> minutes since midnight
function rp_minutes(s) {
  if (!s) return null;
  var m = String(s).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3]) / 60 : 0);
}

function rp_date(s) {
  var m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function rp_clock(minutes) {
  var d = new Date(2000, 0, 1, 0, 0, 0);
  d.setMinutes(Math.round(minutes));
  return d.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
}

// A recorded time; with its date when it isn't today's.
function rp_when(stamp, today) {
  var date = rp_date(stamp);
  var t = rp_clock(rp_minutes(stamp));
  if (date && today && date != today) {
    var p = date.split('-');
    t = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
          .toLocaleDateString([], {month: 'short', day: 'numeric'}) + ' ' + t;
  }
  return t;
}

function rp_duration(minutes) {
  minutes = Math.round(Math.abs(minutes));
  if (minutes < 60) return minutes + ' min';
  var h = Math.floor(minutes / 60), m = minutes % 60;
  return h + ' hr' + (m > 0 ? ' ' + m + ' min' : '');
}

// Within this many minutes counts as on time.
var RP_ON_TIME = 3;

// late: minutes behind the planned start (negative for ahead)
function rp_chip(late, projected) {
  if (late === null) return '';
  var cls, text;
  if (Math.abs(late) < RP_ON_TIME) {
    cls = 'rp-ontime';
    text = 'on time';
  } else if (late > 0) {
    cls = 'rp-late';
    text = (projected ? '~' : '') + rp_duration(late) + ' late';
  } else {
    cls = 'rp-early';
    text = (projected ? '~' : '') + rp_duration(late) + ' early';
  }
  return '<span class="rp-chip ' + cls + '">' + text + '</span>';
}

var RP_STATUS = {
  'done': 'Done',
  'racing': 'Racing',
  'paused': 'Started',
  'next': 'Next',
  'waiting': ''
};

var g_race_plan_html = '';

function render_race_plan(plan) {
  if (!plan || !plan.entries) return;
  var entries = plan.entries;
  var rate = plan.heats_per_hour > 0 ? plan.heats_per_hour : 30;
  var now = rp_minutes(plan.now);
  var today = rp_date(plan.now);

  // Project the rest of the day from now: the round racing now finishes its
  // remaining heats, then each round still to race, in plan order, starts when
  // the one before ends (but not before its planned time).
  var clock = now;
  var info = [];
  $.each(entries, function(i, e) {
    var x = {planned: rp_minutes(e.planned), start: null, end: null, late: null, projected: false};
    if (e.actual_start) {
      x.start = rp_minutes(e.actual_start);
      if (rp_date(e.actual_start) != today) x.other_day = true;
    }
    if (e.actual_end) x.end = rp_minutes(e.actual_end);
    if (x.planned !== null && x.start !== null && !x.other_day) {
      x.late = x.start - x.planned;
    }
    if (e.status == 'racing' && clock !== null) {
      var remaining = Math.max((e.est_heats || 0) - e.heats_run, 0);
      x.end = now + 60 * remaining / rate;
      x.projected_end = true;
      clock = x.end;
    }
    info.push(x);
  });
  var headline_late = null;   // for the next planned round still to start
  $.each(entries, function(i, e) {
    var x = info[i];
    if (e.status == 'done' || e.status == 'racing') return;
    var remaining = e.est_heats === null ? null : Math.max(e.est_heats - e.heats_run, 0);
    if (clock === null || remaining === null) {
      clock = null;
      return;
    }
    var start = clock;
    if (x.planned !== null) {
      if (headline_late === null) headline_late = clock - x.planned;
      start = Math.max(clock, x.planned);
    }
    if (e.status != 'paused') {
      x.start = start;
      x.projected = true;
      if (x.planned !== null) x.late = start - x.planned;
    }
    x.end = start + 60 * remaining / rate;
    x.projected_end = true;
    clock = x.end;
  });

  // The headline: how the day's going against the plan.
  var any_started = entries.some(function(e) { return e.heats_run > 0 || e.status == 'racing'; });
  var first_planned = null;
  $.each(info, function(i, x) {
    if (x.planned !== null && (first_planned === null || x.planned < first_planned)) first_planned = x.planned;
  });
  var all_done = entries.length > 0 && entries.every(function(e) { return e.status == 'done'; });
  var headline = '', headline_cls = '';
  if (entries.length == 0) {
    headline = 'No rounds in the Race Plan yet.';
  } else if (all_done) {
    var last_end = null;
    $.each(info, function(i, x) { if (x.end !== null && (last_end === null || x.end > last_end)) last_end = x.end; });
    headline = 'Every round in the Race Plan is done'
      + (last_end !== null ? ', finishing at ' + rp_clock(last_end) : '') + '.';
    headline_cls = 'rp-ontime';
  } else if (!any_started && first_planned !== null && now !== null && now < first_planned) {
    headline = 'Racing is planned to start at ' + rp_clock(first_planned)
      + ' (in ' + rp_duration(first_planned - now) + ').';
  } else if (headline_late !== null) {
    if (Math.abs(headline_late) < RP_ON_TIME) {
      headline = 'On schedule.';
      headline_cls = 'rp-ontime';
    } else if (headline_late > 0) {
      headline = 'About ' + rp_duration(headline_late) + ' behind plan.';
      headline_cls = 'rp-late';
    } else {
      headline = 'About ' + rp_duration(headline_late) + ' ahead of plan.';
      headline_cls = 'rp-early';
    }
  } else if (clock !== null && any_started) {
    headline = 'The rest of the plan should finish around ' + rp_clock(clock) + '.';
  }

  var html = '';
  if (headline) {
    html += '<p class="rp-headline ' + headline_cls + '">' + $('<span/>').text(headline).html() + '</p>';
  }
  html += '<ol class="rp-list">';
  $.each(entries, function(i, e) {
    var x = info[i];
    var parts = [];
    if (x.planned !== null) parts.push('Planned ' + rp_clock(x.planned));
    if (e.status == 'done') {
      if (e.actual_start && e.actual_end) {
        parts.push('Ran ' + rp_when(e.actual_start, today) + '\u2013' + rp_clock(rp_minutes(e.actual_end)));
      }
      parts.push(e.heats_run + ' heat' + (e.heats_run == 1 ? '' : 's'));
    } else if (e.status == 'racing' || e.status == 'paused') {
      if (e.actual_start) parts.push('Started ' + rp_when(e.actual_start, today));
      parts.push(e.heats_run + ' of ' + (e.heats_scheduled || '?') + ' heats');
      if (x.end !== null) parts.push((e.status == 'racing' ? 'ends ~' : 'could finish ~') + rp_clock(x.end));
    } else {
      if (e.est_heats !== null) parts.push('~' + e.est_heats + ' heats');
      if (x.projected && x.start !== null && (x.planned === null || Math.abs(x.start - x.planned) >= 1)) {
        parts.push('expected ~' + rp_clock(x.start));
      }
    }
    var name = e['class'] + ', Round ' + e.round;
    var status = RP_STATUS[e.status] || '';
    html += '<li class="rp-entry rp-' + e.status + '">'
      + '<div class="rp-top">'
      + '<span class="rp-name">' + $('<span/>').text(name).html() + '</span>'
      + (status ? '<span class="rp-status">' + status + '</span>' : '')
      + '</div>'
      + '<div class="rp-detail">' + parts.join(' \u00b7 ')
      + (e.status == 'done' || x.projected || e.status == 'racing' || e.status == 'paused'
         ? ' ' + rp_chip(x.late, x.projected) : '')
      + '</div>'
      + '</li>';
  });
  html += '</ol>';

  if (html != g_race_plan_html) {
    g_race_plan_html = html;
    $('#race-plan-view').html(html);
  }
}
