<?php
// For kiosks with "Show next round" ticked (js/kiosk-poller.js): the round
// racing now and the next one in the Race Plan, with its time.  No sign-in
// needed: it's what the kiosk screens show anyone.

require_once('inc/json-race-plan.inc');

json_out('race-plan-next', race_plan_next());
?>
