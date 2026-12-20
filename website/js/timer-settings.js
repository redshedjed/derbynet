'use strict';

// The Timer Settings window's contents, for both pages that have one: Timer
// Testing (timer-test.js) and the timer page (derbynet-timer's main.js).
//
// The timer interface reports its settings ("flags") with code-style names.
// This gives each one a plain name and description, and says which timers it
// makes a difference to.  A flag that's not listed here is still shown, with the
// name and description the timer interface gave.

// Timers that report the start gate opening and closing
var GATE_TIMERS = /SmartLine|FastTrack.*\bK|^Derby Timer|PDT|Bert Drake/i;

// In the order to show them.
//   section:  which heading it goes under, from TIMER_SETTING_SECTIONS
//   timers:   matches the names (in profiles.js) of the timers it matters to;
//             leave out if that's all of them
var TIMER_SETTINGS = [
  {flag: 'fasttrack-automatic-gate-release',
   section: 'gate',
   label: "Automatic gate release is installed",
   help: "Turn on if your track has MicroWizard's light tree and automatic gate release. "
     + "The Race Dashboard then has a Start Race button. If it's installed and this is off, "
     + "the gate can open as soon as a heat is staged.",
   timers: /FastTrack.*\bK/i},
  {flag: 'remote-start-starts-heat',
   section: 'gate',
   label: "Start Race button starts the clock",
   help: "Count the heat as started when Start Race is pressed, instead of waiting for the "
     + "timer to notice the gate open. Only matters if DerbyNet releases the gate.",
   timers: /FastTrack.*\bK|PDT|Derby Magic/i},
  {flag: 'min-gate-time',
   section: 'gate',
   label: "Ignore brief gate movements",
   help: "The gate has to stay open or closed for longer than this to count. Raise it if heats "
     + "start by themselves while cars are being staged. Normally 500.",
   unit: "milliseconds",
   timers: GATE_TIMERS},
  {flag: 'no-gate-watcher',
   section: 'gate',
   label: "Don't check the start gate",
   help: "Stop asking the timer whether the gate is open. Only for a timer that has trouble "
     + "with being asked: DerbyNet may then not know when a heat starts.",
   timers: /SmartLine|FastTrack.*\bK|The Judge|^Derby Timer|PDT|Bert Drake/i},
  {flag: 'fasttrack-disable-laser-reset',
   section: 'gate',
   label: "Don't reset the laser start gate",
   help: "Stop sending the laser reset command before each heat. Normally off: DerbyNet "
     + "already skips it if the timer says it doesn't have a laser reset.",
   timers: /FastTrack.*\bK/i},
  {flag: 'dtr-gate-release',
   section: 'gate',
   label: "Release the gate through the serial cable",
   help: "Experimental. For a start gate wired to the serial port's DTR line, such as "
     + "New Directions' SCI device.",
   timers: /The Judge/i},

  {flag: 'delay-reset-after-race',
   section: 'timing',
   label: "Keep times on the timer's display",
   help: "How long to wait after a heat before setting the timer up for the next one. "
     + "Normally 10.",
   unit: "seconds"},
  {flag: 'reset-after-start',
   section: 'timing',
   label: "Give up on an unfinished heat",
   help: "How long after the start to keep waiting for every car, before getting the timer "
     + "ready again. Normally 11; 0 means never give up.",
   unit: "seconds"},

  {flag: 'newline-expected-ms',
   section: 'trouble',
   label: "Wait for the rest of a message",
   help: "How long the timer can pause partway through a message before DerbyNet takes it as "
     + "complete. Normally 200; 0 means wait forever.",
   unit: "milliseconds"},
  {flag: 'debug-io',
   section: 'trouble',
   label: "Detailed connection log",
   help: "Record everything sent to and from the timer, to help track down a problem."},

  // The timer interface's HeatResult (result.js) keeps only the times, so for
  // now this doesn't matter to any timer.
  {flag: 'ignore-place',
   section: 'timing',
   label: "Ignore the timer's finishing places",
   help: "Work out places from the times alone.",
   timers: /(?!)/},
];

var TIMER_SETTING_SECTIONS = [
  {key: 'gate', title: "Start gate"},
  {key: 'timing', title: "Between heats"},
  {key: 'trouble', title: "Troubleshooting", folded: true},
  {key: 'unused', title: "Not used by your timer", folded: true},
];

// Fills container with the settings.  timer_name may be blank, if no timer's been
// identified; then nothing is put aside as unused.  send_change(input, value,
// revert) is called for each change the user makes, with a string value.
function render_timer_settings(container, flags, timer_name, send_change) {
  container.empty();

  var by_section = {};
  function add(section, f, info) {
    (by_section[section] = by_section[section] || []).push(
      $("<div class='setting-row'/>")
        .append($("<div class='setting-text'/>")
                .append($("<div class='setting-label'/>").text(info.label))
                .append($("<div class='setting-help'/>").text(info.help)))
        .append(make_flag_control(f, info, send_change)));
  }
  TIMER_SETTINGS.forEach(function(info) {
    var f = flags.find(function(f) { return f.name == info.flag; });
    if (f) {
      var unused = timer_name && info.timers && !info.timers.test(timer_name);
      add(unused ? 'unused' : info.section, f, info);
    }
  });
  flags.forEach(function(f) {
    if (!TIMER_SETTINGS.some(function(info) { return info.flag == f.name; })) {
      add('trouble', f, {label: f.name, help: f.description});
    }
  });

  TIMER_SETTING_SECTIONS.forEach(function(section) {
    if (by_section[section.key]) {
      $(section.folded ? "<details class='setting-section'/>" : "<div class='setting-section'/>")
        .append($(section.folded ? "<summary/>" : "<h4/>").text(section.title))
        .append(by_section[section.key])
        .appendTo(container);
    }
  });
}

function make_flag_control(f, info, send_change) {
  var control = $("<div class='setting-control'/>");
  // A change that hasn't reached the timer yet is still the user's choice
  var value = String(f.hasOwnProperty('pending') ? f.pending : f.value);
  if (f.type == 'bool') {
    $("<input type='checkbox' class='flipswitch'/>")
      .prop('checked', value != 'false')
      .attr({'data-flag': f.name, 'aria-label': info.label})
      .on('change', function() {
        var checkbox = $(this);
        var checked = checkbox.is(':checked');
        send_change(checkbox, checked ? 'true' : 'false', function() {
          checkbox.prop('checked', !checked);
          flipswitch_refresh(checkbox);
        });
      })
      .appendTo(control);
  } else {
    var is_number = f.type == 'int' || f.type == 'long';
    $("<input type='text' class='not-mobile'/>")
      .toggleClass('number', is_number)
      .attr({'data-flag': f.name, 'aria-label': info.label, 'original': value})
      .attr('inputmode', is_number ? 'numeric' : null)
      .val(value)
      .on('input', on_setting_typing)
      .on('change', function() { on_setting_entered($(this), is_number, send_change); })
      .on('keydown', function(evt) {
        var input = $(this);
        if (evt.key == 'Enter') {
          evt.preventDefault();
          on_setting_entered(input, is_number, send_change);
        } else if (evt.key == 'Escape') {
          // Escape also closes the window: drop what was typed, not apply it.
          input.val(input.attr('original'));
          on_setting_typing.call(this);
        }
      })
      .appendTo(control);
    if (info.unit) {
      $("<span class='setting-unit'/>").text(info.unit).appendTo(control);
    }
  }
  return control.append("<div class='setting-status' role='status'></div>");
}

// Text and number settings are sent by pressing Enter or leaving the field, not
// for each character.
function on_setting_typing() {
  var input = $(this);
  show_setting_status(setting_status_for(input), "waiting",
                      input.val() == input.attr('original') ? "" : "Press Enter to apply");
}

function on_setting_entered(input, is_number, send_change) {
  var original = input.attr('original');
  var value = input.val().trim();
  if (value == original) {
    input.val(original);
    return;  // E.g. leaving the field after pressing Enter: keep the note
  }
  if (is_number) {
    if (!/^\d+$/.test(value)) {
      input.val(original);
      show_setting_status(setting_status_for(input), "problem",
                          "Not changed: enter a whole number");
      return;
    }
    value = String(parseInt(value, 10));  // As the timer will report it
  }
  input.val(value).attr('original', value);
  send_change(input, value, function() {
    input.val(original).attr('original', original);
  });
}

// The note beside a setting that says how a change is getting on
function setting_status_for(input) {
  return input.closest('.setting-control').find('.setting-status');
}

var SETTING_UNSAVED = "Applied, but couldn't be saved: it will be lost when the timer restarts";

function show_setting_status(status, kind, text) {
  // Leave an unchanged note alone, so screen readers don't repeat it.
  if (status.text() != text) {
    status.removeClass("applied waiting problem").addClass(kind).text(text);
  }
}
