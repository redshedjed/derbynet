<?php
// The Timer Settings window: the timer's own settings (port, model, and the
// settings its model has), as the timer reports them.  Opened by
// handle_timer_settings_button() in js/timer-settings-modal.js, which needs
// js/timer-settings.js and css/timer-settings.css.  On the Timer Testing and
// Settings pages.
?>
<div id='timer_settings_modal' class='modal_dialog wide_modal hidden block_buttons'>
  <h3>Timer Settings</h3>
  <p id="timer_settings_timer"></p>
  <p id="timer_settings_hint">Changes take effect right away, and are remembered.</p>
  <p id="timer_settings_empty" class="hidden">No settings to show yet.
    They appear here once a timer has connected.</p>

  <div id='timer_settings_port_and_device'>
    <div id='timer_settings_port'>
      <select></select>
      <div class="setting-status" role="status"></div>
    </div>
    <div id='timer_settings_device'>
      <select></select>
      <div class="setting-status" role="status"></div>
    </div>
  </div>

  <div id="timer_settings_modal_flags"></div>
  <input type="button" value="Close"
      onclick='close_modal("#timer_settings_modal");'/>
</div>
