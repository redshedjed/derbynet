#! /bin/bash
BASE_URL=$1
set -e -E -o pipefail
source `dirname $0`/common.sh
cat >anonymous.index.tmp <<EOF
          <a class="button_link tile_silver" href="ondeck.php">Race Schedule</a>
          <a class="button_link tile_silver" href="racer-results.php">Results By Racer</a>
          <a class="button_link tile_black" href="about.php">About</a>
          <a class="button_link tile_black" href="login.php">Log in</a>
EOF

## Every page, and every action

user_logout

OK=1
( curl_get index.php | grep '<a' | grep button_link | diff -b - anonymous.index.tmp ) || OK=0
if [ $OK -eq 0 ]; then
    curl_get index.php | grep '<a' | grep button_link
    test_fails Anonymous index page
fi

curl_postj action.php "action=kiosk.assign" | check_jfailure

curl_postj action.php "action=result.delete" | check_jfailure
curl_postj action.php "action=racer.edit" | check_jfailure
curl_postj action.php "action=result.write" | check_jfailure
curl_postj action.php "action=racer.import" | check_jfailure

# curl_postj action.php "action=role.login" | check_jfailure
curl_postj action.php "action=racer.add" | check_jfailure
curl_postj action.php "action=racer.pass" | check_jfailure
# TODO Replay application registers itself without credentials, a security weakness.
# curl_post action.php "action=register-replay" | check_failure
curl_postj action.php "action=replay.test" | check_jfailure
curl_postj action.php "action=schedule.reschedule" | check_jfailure
curl_postj action.php "action=schedule.generate" | check_jfailure
curl_postj action.php "action=heat.select" | check_jfailure
curl_post action.php "action=timer-message" | check_failure
curl_postj action.php "action=award.xbs" | check_jfailure

# Actions that used to run without a permission check
curl_postj action.php "action=roster.new&roundid=1&top=3" | check_jfailure
curl_postj action.php "action=playlist.start" | check_jfailure
curl_postj action.php "action=photo.crop&image_name=x.jpg" | check_jfailure
curl_postj action.php "action=test.setup&slide=x.png" | check_jfailure
curl_postj action.php "action=timer.test&test-mode=1" | check_jfailure
curl_postj action.php "action=timer.assign-port&port=x" | check_jfailure
curl_postj action.php "action=timer.assign-device&device=x" | check_jfailure
curl_postj action.php "action=timer.assign-flag&flag=x&value=x" | check_jfailure

# An anonymous user can save a check-in preference, but can't grant themselves
# permissions through session.write.
curl_postj action.php "action=session.write&session_barcode-action=checkin" | check_jsuccess
curl_postj action.php "action=session.write&session_barcode-action=x" | check_jfailure
curl_postj action.php "action=session.write&session_permissions=-1" | check_jfailure
curl_postj action.php "action=heat.select" | check_jfailure

# What an anonymous user mustn't be able to read
curl_get "action.php?query=snapshot.get" | check_failure
curl_getj "action.php?query=file.directory.nodata&path=/" | check_jfailure
curl_getj "action.php?query=file.stat&path=/etc/passwd" | check_jfailure
user_login_admin
curl_postj action.php "action=settings.write&visitor-wifi-password=not-for-all" | check_jsuccess
curl_getj "action.php?query=settings.list" | jq '.settings."visitor-wifi-password"' | expect_eq '"not-for-all"'
user_logout
curl_getj "action.php?query=settings.list" | jq '.settings | has("visitor-wifi-password") or has("db-connection")' | expect_eq false
curl_getj "action.php?query=settings.list&key=visitor-wifi-password" | jq '.settings | length' | expect_eq 0
curl_getj "action.php?query=stats" | jq '.race_info | has("visitor-wifi-password")' | expect_eq false
user_login_admin
curl_postj action.php "action=settings.write&visitor-wifi-password=" | check_jsuccess
user_logout

# Queries don't answer "<success/>" or "<failure/>", so there's really
# nothing to check other than that they parse as JSON.
curl_getj "action.php?query=class.list" > /dev/null
curl_getj "action.php?query=poll.coordinator" | jq . > /dev/null
curl_getj "action.php?query=poll.kiosk" > /dev/null
curl_getj "action.php?query=poll.kiosk.all" > /dev/null
curl_getj "action.php?query=roles.list"  > /dev/null
curl_getj "action.php?query=poll&values=" > /dev/null

cat >admin.index.tmp <<EOF
          <a class="button_link tile_blue" href="checkin.php">Race Check-In</a>
          <a class="button_link tile_blue" href="photo-thumbs.php">Photos</a>
          <a class="button_link tile_blue" href="print.php">Printables</a>
          <a class="button_link tile_blue" href="judging.php">Judging</a>
          <a class="button_link tile_silver" href="ondeck.php">Race Schedule</a>
          <a class="button_link tile_silver" href="racer-results.php">Results By Racer</a>
          <a class="button_link tile_silver" href="standings.php">Standings</a>
          <a class="button_link tile_red" href="coordinator.php">Race Dashboard</a>
          <a class="button_link tile_red" href="kiosk-dashboard.php">Kiosk Dashboard</a>
          <a class="button_link tile_red" href="awards-presentation.php">Present Awards</a>
          <a class="button_link tile_gold" href="setup.php">Set-Up</a>
          <a class="button_link tile_gold" href="export.php">Export Results</a>
          <a class="button_link tile_gold" href="history.php">Retrospective</a>
          <a class="button_link tile_black" href="about.php">About</a>
          <a class="button_link tile_black" href="quickref.php">Quick Reference</a>
          <a class="button_link tile_black" href="login.php?logout">Log out</a>
EOF

user_login_admin
( curl_get index.php | grep '<a' | grep button_link | diff -b - admin.index.tmp ) || OK=0
if [ $OK -eq 0 ]; then
    curl_get index.php | grep '<a' | grep button_link
    test_fails Administrator index page
fi
user_logout

# The race coordinator runs the event: no Set-Up, Export or Retrospective
cat >coordinator.index.tmp <<EOF
          <a class="button_link tile_blue" href="checkin.php">Race Check-In</a>
          <a class="button_link tile_blue" href="photo-thumbs.php">Photos</a>
          <a class="button_link tile_blue" href="print.php">Printables</a>
          <a class="button_link tile_blue" href="judging.php">Judging</a>
          <a class="button_link tile_silver" href="ondeck.php">Race Schedule</a>
          <a class="button_link tile_silver" href="racer-results.php">Results By Racer</a>
          <a class="button_link tile_silver" href="standings.php">Standings</a>
          <a class="button_link tile_red" href="coordinator.php">Race Dashboard</a>
          <a class="button_link tile_red" href="kiosk-dashboard.php">Kiosk Dashboard</a>
          <a class="button_link tile_red" href="awards-presentation.php">Present Awards</a>
          <a class="button_link tile_black" href="about.php">About</a>
          <a class="button_link tile_black" href="quickref.php">Quick Reference</a>
          <a class="button_link tile_black" href="login.php?logout">Log out</a>
EOF

user_login_coordinator
( curl_get index.php | grep '<a' | grep button_link | diff -b - coordinator.index.tmp ) || OK=0
if [ $OK -eq 0 ]; then
    curl_get index.php | grep '<a' | grep button_link
    test_fails Coordinator index page
fi
user_logout

( curl_get index.php | grep '<a' | grep button_link | diff -b - anonymous.index.tmp ) || OK=0
if [ $OK -eq 0 ]; then
    test_fails Anonymous index page again
fi

cat >racecrew.index.tmp <<EOF
          <a class="button_link tile_blue" href="checkin.php">Race Check-In</a>
          <a class="button_link tile_blue" href="photo-thumbs.php">Photos</a>
          <a class="button_link tile_blue" href="print.php">Printables</a>
          <a class="button_link tile_blue" href="judging.php">Judging</a>
          <a class="button_link tile_silver" href="ondeck.php">Race Schedule</a>
          <a class="button_link tile_silver" href="racer-results.php">Results By Racer</a>
          <a class="button_link tile_silver" href="standings.php">Standings</a>
          <a class="button_link tile_black" href="about.php">About</a>
          <a class="button_link tile_black" href="quickref.php">Quick Reference</a>
          <a class="button_link tile_black" href="login.php?logout">Log out</a>
EOF

user_login_crew
( curl_get index.php | grep '<a' | grep button_link | diff -b - racecrew.index.tmp ) || OK=0
if [ $OK -eq 0 ]; then
    curl_get index.php | grep '<a' | grep button_link
    test_fails Race crew index page
fi
user_logout

( curl_get index.php | grep '<a' | grep button_link | diff -b - anonymous.index.tmp ) || OK=0
if [ $OK -eq 0 ]; then
    curl_get index.php | grep '<a' | grep button_link
    test_fails Anonymous third time
fi

rm *.index.tmp

