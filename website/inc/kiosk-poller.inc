<?php

// This script should get included by any page that's expected to operate
// under kiosk.php.

?>
<script type="text/javascript" src="js/ajax-setup.js"></script>
<script type="text/javascript" src="js/kiosk-poller.js"></script>
<script type="text/javascript">
<?php
// This kiosk's options (kiosk.php); with "Show Wi-Fi QR codes" ticked, the
// codes too, for js/kiosk-poller.js to show in a corner.  (Only then: they
// include the visitor Wi-Fi's password.)
$kiosk_options = function_exists('kiosk_parameters') ? kiosk_parameters() : array();
if (!is_array($kiosk_options)) {
  $kiosk_options = array();
}
$kiosk_wifi_codes = null;
if (!empty($kiosk_options['wifi_qr'])) {
  require_once('inc/visitor-wifi.inc');
  $kiosk_wifi_codes = visitor_wifi_codes();
}
?>
var g_kiosk_options = <?php echo json_encode((object) $kiosk_options); ?>;
var g_kiosk_wifi_codes = <?php echo json_encode($kiosk_wifi_codes); ?>;
<?php

if (!isset($_GET['page'])) {
  // $g_kiosk_address is assigned in kiosk.php
  $kpage = kiosk_page($g_kiosk_address);
?>
// Which kiosk this is: stations (track cameras, photo stands) check in as
// kiosk-<address>, so the Kiosk Dashboard can show how they're doing.
var g_kiosk_address = <?php echo json_encode($g_kiosk_address); ?>;

$(function() { KioskPoller.start(<?php echo json_encode($g_kiosk_address); ?>,
                                 <?php echo json_encode($kpage['page']); ?>); });

<?php
}  // if
?>
</script>

