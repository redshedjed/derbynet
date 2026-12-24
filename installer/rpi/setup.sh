#! /bin/bash
#
# One-time setup of a Raspberry Pi for DerbyNet.  Installs everything needed for
# every role (server, standby, kiosk -- a display, track camera or photo stand,
# as the Kiosk Dashboard decides -- timer, and video, the hub for network
# cameras).  Which roles the Pi actually performs
# is chosen by ROLES= in derbynet.conf on the SD card's boot partition, and can
# be changed later without re-running this script.
#
# Run from a DerbyNet source checkout, as the user who'll be logged in to the
# desktop (not with sudo; the script calls sudo itself):
#
#   bash installer/rpi/setup.sh                 # keeps existing ROLES, or asks
#   bash installer/rpi/setup.sh --roles "server kiosk"
#
# Safe to re-run: re-running also deploys the checkout's current website code.
# Needs internet access the first time (to install packages).

set -e

ROLES_ARG=""
while [ $# -gt 0 ] ; do
    case "$1" in
        --roles) ROLES_ARG="$2" ; shift 2 ;;
        --roles=*) ROLES_ARG="${1#--roles=}" ; shift ;;
        *) echo "Usage: $0 [--roles \"server kiosk ...\"]" >&2 ; exit 1 ;;
    esac
done

if [ "$(id -u)" -eq 0 ] ; then
    echo "Run this as the user who'll be logged in to the desktop, not as root or with sudo." >&2
    exit 1
fi
command -v apt-get >/dev/null || { echo "This script is for Raspberry Pi OS (Debian)." >&2 ; exit 1 ; }

REPO=$(cd "$(dirname "$0")/../.." && pwd)
for f in website/index.php installer/rpi/kiosk.sh installer/rpi/derbynet-pi installer/rpi/derbynet-pi.conf \
         installer/nginx-configs/conf.d/derbynet_log_format.conf templates/timer.html \
         timer/derbynet-timer/src/js/profiles.js timer/headless/derbynet-timer.js \
         timer/headless/package-lock.json ; do
    [ -f "$REPO/$f" ] || { echo "Missing $REPO/$f; run this from a DerbyNet source checkout." >&2 ; exit 1 ; }
done

if [ -f /boot/firmware/config.txt ] ; then
    BOOT_DIR=/boot/firmware
else
    BOOT_DIR=/boot
fi
BOOT_CONF="$BOOT_DIR/derbynet.conf"
ME=$(id -un)

HAVE_DESKTOP=0
if [ -e /usr/bin/labwc ] || [ -e /usr/bin/wayfire ] || [ -e /usr/bin/startlxde-pi ] ; then
    HAVE_DESKTOP=1
fi

step() { echo ; echo "==> $*" ; }

# Strips Windows line endings, in case the checkout came from a Windows machine.
install_text() {  # install_text MODE SRC DEST
    sed -e 's/\r$//' "$2" | sudo tee "$3" > /dev/null
    sudo chmod "$1" "$3"
}

######## Initial roles

if [ -z "$ROLES_ARG" ] && ! { [ -f "$BOOT_CONF" ] && grep -q '^ROLES=' "$BOOT_CONF" ; } ; then
    echo "Which roles should this Pi start with?  Any of: server standby kiosk timer video"
    echo "(You can change this later by editing $BOOT_CONF.)"
    read -r -p "Roles [kiosk]: " ROLES_ARG
    ROLES_ARG=${ROLES_ARG:-kiosk}
fi

######## Packages

step "Installing packages"
REQUIRED="curl rsync sqlite3 iputils-ping avahi-daemon avahi-utils libnss-mdns
          nginx php-fpm php-curl php-gd php-sqlite3 ssl-cert
          python3 v4l-utils nodejs"
# Installed without the packages apt "recommends": for npm those are a C/C++
# compiler toolchain and ~270 other packages (on Debian 12 and 13), which
# roughly double a first install's time.  The headless timer doesn't need
# them: npm only fetches its two packages, and serialport comes prebuilt.
LEAN="npm"
OPTIONAL=""
if [ $HAVE_DESKTOP -eq 1 ] ; then
    REQUIRED="$REQUIRED x11-utils xbitmaps"
    OPTIONAL="$OPTIONAL unclutter x11-xserver-utils wlrctl rpicam-apps"
    # For DerbyNet Pi Manager to show what's on the screen
    OPTIONAL="$OPTIONAL grim wayvnc"
fi

missing() {
    for p in "$@" ; do
        dpkg-query -W -f='${Status}' "$p" 2>/dev/null | grep -q "install ok installed" || echo "$p"
    done
}
NEED=$(missing $REQUIRED $LEAN $OPTIONAL)
if [ $HAVE_DESKTOP -eq 1 ] && [ ! -x /usr/bin/chromium ] && [ ! -x /usr/bin/chromium-browser ] ; then
    NEED="$NEED chromium"
fi
if [ -n "$(echo $NEED)" ] ; then
    sudo apt-get update
    # shellcheck disable=SC2046
    sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y $(missing $REQUIRED)
    # shellcheck disable=SC2046
    sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends $(missing $LEAN)
    HAD_WAYVNC=1
    [ -n "$(missing wayvnc)" ] && HAD_WAYVNC=0
    for p in $(missing $OPTIONAL) ; do
        sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y "$p" || echo "(optional package $p not available; skipping)"
    done
    # It's started only while someone's watching, through SSH, so shouldn't be
    # listening on the network.  (If it was already here, it's left as it was.)
    if [ $HAD_WAYVNC -eq 0 ] ; then
        sudo systemctl disable --now wayvnc.service wayvnc-control.service 2>/dev/null || true
    fi
    if [ $HAVE_DESKTOP -eq 1 ] && [ ! -x /usr/bin/chromium ] && [ ! -x /usr/bin/chromium-browser ] ; then
        sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y chromium \
            || sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y chromium-browser
    fi
else
    echo "All packages already installed."
fi

######## go2rtc, for the video role (the hub for network cameras)

# A single program, from its GitHub releases (it isn't packaged for Raspberry
# Pi OS).  Pinned, so every Pi runs the same, tested version.  Installed on
# every Pi, so any of them can take on the video role later; a failed download
# only matters to that role.
GO2RTC_VERSION=1.9.9
GO2RTC_STAMP=/usr/local/lib/derbynet/go2rtc.version
step "Installing go2rtc $GO2RTC_VERSION (for the video role)"
case "$(uname -m)" in
    aarch64) GO2RTC_ARCH=arm64 GO2RTC_SHA256=d13d4d692833d9606ac0d0e25675bba58e804f3f401e4f70761c867f38d2777a ;;
    armv7l) GO2RTC_ARCH=arm GO2RTC_SHA256=8c5a563fe8d6b8a59f5a2b48364072681e6ba0d99b75c4f3ad5d7897cc587b30 ;;
    armv6l) GO2RTC_ARCH=armv6 GO2RTC_SHA256=ac1fb009b05d5da9b6afcae22792ab14f0181ee53af7f2e4dc79a9bc8543b3d3 ;;
    x86_64) GO2RTC_ARCH=amd64 GO2RTC_SHA256=aca941066c816cd69f4d689bf556f924057f5087449c2fdd7d5854d9aaec8ea9 ;;
    *) GO2RTC_ARCH="" ;;
esac
if [ -x /usr/local/bin/go2rtc ] && [ "$(cat "$GO2RTC_STAMP" 2>/dev/null)" = "$GO2RTC_VERSION" ] ; then
    echo "Already installed."
elif [ -z "$GO2RTC_ARCH" ] ; then
    echo "WARNING: no go2rtc download for $(uname -m); the video role won't work on this Pi."
else
    GO2RTC_TMP=$(mktemp)
    if curl --fail --silent --show-error --location -o "$GO2RTC_TMP" \
            "https://github.com/AlexxIT/go2rtc/releases/download/v$GO2RTC_VERSION/go2rtc_linux_$GO2RTC_ARCH" \
            && echo "$GO2RTC_SHA256  $GO2RTC_TMP" | sha256sum --check --quiet ; then
        sudo install -m 755 "$GO2RTC_TMP" /usr/local/bin/go2rtc
        sudo mkdir -p "$(dirname "$GO2RTC_STAMP")"
        echo "$GO2RTC_VERSION" | sudo tee "$GO2RTC_STAMP" > /dev/null
    else
        echo "WARNING: couldn't download go2rtc; the video role won't work until setup.sh is re-run with internet access."
    fi
    rm -f "$GO2RTC_TMP"
fi
if ! id derbynet-video > /dev/null 2>&1 ; then
    sudo useradd --system --home-dir /var/lib/derbynet-video --no-create-home \
         --shell /usr/sbin/nologin derbynet-video
fi
sudo mkdir -p /var/lib/derbynet-video/www /etc/derbynet-video
# go2rtc's configuration holds camera passwords
sudo chown root:derbynet-video /etc/derbynet-video
sudo chmod 750 /etc/derbynet-video

######## DerbyNet website, from this checkout

step "Deploying DerbyNet website from $REPO"
WWW=/var/www/html/derbynet

# A few website files are generated by DerbyNet's ant build rather than kept in
# git (see build.xml's "generated" target).  Make the ones the site needs, the
# same way, in the checkout's (git-ignored) website directory.
cp "$REPO/templates/banner.inc" "$REPO/website/inc/banner.inc"
if git -C "$REPO" rev-parse HEAD > /dev/null 2>&1 ; then
    git -C "$REPO" rev-list HEAD --count > "$REPO/website/inc/generated-version.inc"
    DIRTY=""
    [ -n "$(git -C "$REPO" status --short 2>/dev/null)" ] && DIRTY="-modified"
    echo "$(git -C "$REPO" rev-parse HEAD)$DIRTY" > "$REPO/website/inc/generated-commit-hash.inc"
else
    echo "0" > "$REPO/website/inc/generated-version.inc"
    echo "unknown" > "$REPO/website/inc/generated-commit-hash.inc"
fi
date '+%B %-d %Y' > "$REPO/website/inc/generated-build-date.inc"
# The browser-based timer page, as build.xml's "timer-in-browser" target makes it.
mkdir -p "$REPO/website/js/timer"
rm -f "$REPO"/website/js/timer/*.js   # including any no longer in the timer
cp "$REPO"/timer/derbynet-timer/src/js/*.js "$REPO/website/js/timer/"
cp "$REPO"/timer/derbynet-timer/src/css/*.css "$REPO/website/css/"
BRANCH=$(git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null | sed 's/master/dev/')
sed -e 's/@PHP_START@/<?php/' -e 's/@PHP_END@/?>/' \
    -e "s/@BRANCH@/${BRANCH:-unknown}/" \
    -e "s/@REV_COUNT@/$(cat "$REPO/website/inc/generated-version.inc")/" \
    -e "s/@BUILD_DATE@/$(date '+%B %-d %Y')/" \
    "$REPO/templates/timer.html" > "$REPO/website/timer.php"


USER_IMAGES=/var/lib/derbynet/user_images
sudo mkdir -p "$WWW/local" /var/lib/derbynet/imagery /var/lib/derbynet/slides "$USER_IMAGES"
# Den emblems are kept with the data, where the website can save uploads, updates
# leave them alone, and a standby copies them.  First any already in either place:
for d in "$WWW/user_images" "$REPO/website/user_images" ; do
    if [ -d "$d" ] && [ ! -L "$d" ] ; then
        sudo rsync -a --ignore-existing "$d/" "$USER_IMAGES/"
    fi
done
[ -L "$WWW/user_images" ] || sudo rm -rf "$WWW/user_images"
sudo rsync -a --delete --exclude=/local/ --exclude=/user_images "$REPO/website/" "$WWW/"
sudo ln -sfn "$USER_IMAGES" "$WWW/user_images"
sudo cp "$REPO/installer/nginx-configs/index.html" /var/www/html/index.html
# On a live server, SQLite creates and deletes -journal files in the data
# directory while this runs, so a file can vanish mid-walk; don't let that abort
# setup.  Only touch what isn't already www-data's.
sudo find "$WWW/local" /var/lib/derbynet -ignore_readdir_race ! -user www-data \
     -exec chown www-data:www-data {} + 2>/dev/null \
    || echo "WARNING: couldn't fix ownership of every file under /var/lib/derbynet (files changing while DerbyNet runs?)."
sudo chmod 775 "$WWW/local" /var/lib/derbynet

######## PHP

step "Configuring PHP"
FPM_INI=$(ls /etc/php/*/fpm/php.ini | sort -V | tail -n 1)
FPM_POOL=$(dirname "$FPM_INI")/pool.d/www.conf
# Same settings the derbynet-server package uses
sudo sed -i \
     -e 's#^upload_max_filesize = .*#upload_max_filesize = 16M#' \
     -e 's#^post_max_size = .*#post_max_size = 16M#' \
     -e 's#^memory_limit = 128M#memory_limit = 256M#' \
     -e 's#^session.gc_maxlifetime = .*#session.gc_maxlifetime = 28800#' \
     "$FPM_INI"
FPM_SOCKET=$(sed -n -e 's/^listen *= *//p' "$FPM_POOL" | head -n 1)
[ -n "$FPM_SOCKET" ] || { echo "Couldn't find php-fpm's socket in $FPM_POOL" >&2 ; exit 1 ; }

######## nginx

step "Configuring nginx"
[ -f /etc/ssl/certs/ssl-cert-snakeoil.pem ] || sudo make-ssl-cert generate-default-snakeoil
sudo cp "$REPO/installer/nginx-configs/conf.d/derbynet_log_format.conf" /etc/nginx/conf.d/
sudo tee /etc/nginx/sites-available/derbynet > /dev/null <<EOF
# Written by DerbyNet's installer/rpi/setup.sh
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    include snippets/snakeoil.conf;

    root /var/www/html;
    index index.php index.html;
    server_name _;

    access_log /var/log/nginx/access.log derbynet_log;

    location /derbynet {
        index index.php;
    }

    location ~ derbynet/.*\.php(/.*)?\$ {
        client_max_body_size 16M;
        include snippets/fastcgi-php.conf;
        fastcgi_pass unix:$FPM_SOCKET;
        fastcgi_param DERBYNET_CONFIG_DIR $WWW/local;
        fastcgi_param DERBYNET_DATA_DIR /var/lib/derbynet;
    }

    location / {
        try_files \$uri \$uri/ =404;
    }

    # Written by derbynet-pi for roles that serve more (the video hub)
    include /etc/nginx/derbynet.d/*.conf;
}
EOF
sudo mkdir -p /etc/nginx/derbynet.d
# Not for anyone to download: role passwords and other configuration (local),
# and PHP source that isn't run as a page
sudo tee /etc/nginx/derbynet.d/private.conf > /dev/null <<'EOF'
# Written by DerbyNet's installer/rpi/setup.sh
location ^~ /derbynet/local/ { deny all; }
location ~ \.inc$ { deny all; }
location ~ /\. { deny all; }
EOF
# Browsers (kiosks included) check for a newer script or stylesheet before using
# their own copy, so they don't mix old ones with new pages after an update
sudo tee /etc/nginx/derbynet.d/static.conf > /dev/null <<'EOF'
# Written by DerbyNet's installer/rpi/setup.sh
location ~ ^/derbynet/(js|css)/ { add_header Cache-Control no-cache; }
EOF
sudo rm -f /etc/nginx/sites-enabled/default
sudo ln -sf /etc/nginx/sites-available/derbynet /etc/nginx/sites-enabled/derbynet
sudo nginx -t

######## Scripts

step "Installing DerbyNet scripts"
sudo mkdir -p /usr/share/derbynet/scripts
install_text 755 "$REPO/installer/rpi/kiosk.sh" /usr/share/derbynet/scripts/kiosk.sh
# Left over from the photo scripts (now the website's Photo Stand page)
sudo rm -rf /usr/share/derbynet/scripts/lib /usr/share/derbynet/conf
sudo rm -f /usr/share/derbynet/scripts/photostand.sh /usr/share/derbynet/scripts/shoot-then-scan.sh \
           /usr/share/derbynet/scripts/*.png
# ... and from the Java timer and the derbynet-extras package
sudo rm -rf /usr/share/derbynet/scripts/derby-timer.sh /usr/share/derbynet/autostart
install_text 755 "$REPO/installer/rpi/derbynet-pi" /usr/local/bin/derbynet-pi
# Left over from an earlier, kiosk-only version of this script
sudo rm -f /usr/local/bin/derbynet-kiosk
rm -f "$HOME/.config/autostart/derbynet-kiosk.desktop"

######## Headless timer

# The timer page's code, run by Node instead of a browser (timer/headless)
step "Installing the headless timer"
TIMER_DIR=/usr/share/derbynet/timer
sudo mkdir -p "$TIMER_DIR/derbynet-timer/src"
sudo rsync -a --delete "$REPO/timer/derbynet-timer/src/js" "$TIMER_DIR/derbynet-timer/src/"
sudo rsync -a --delete --exclude=/node_modules/ --exclude=/version.json \
     "$REPO/timer/headless/" "$TIMER_DIR/headless/"
echo "{\"branch\": \"${BRANCH:-unknown}\"," \
     "\"revision\": $(cat "$REPO/website/inc/generated-version.inc")," \
     "\"date\": \"$(date '+%B %-d %Y')\"}" \
    | sudo tee "$TIMER_DIR/headless/version.json" > /dev/null
# Its two packages (serial ports, and reading the server's replies), as
# locked in package-lock.json
(cd "$TIMER_DIR/headless" && sudo npm ci --omit=dev --no-audit --no-fund --loglevel=error)

######## Configuration files

step "Writing configuration"
if [ ! -f "$BOOT_CONF" ] ; then
    install_text 644 "$REPO/installer/rpi/derbynet-pi.conf" "$BOOT_CONF"
elif ! grep -q '^ROLES=' "$BOOT_CONF" ; then
    # An older derbynet.conf (e.g. from the derbynet-extras package): keep its
    # settings and add the Pi ones after them.
    sed -e 's/\r$//' "$REPO/installer/rpi/derbynet-pi.conf" | sudo tee -a "$BOOT_CONF" > /dev/null
fi
if [ -n "$ROLES_ARG" ] ; then
    sudo sed -i -e 's/\r$//' -e "s/^ROLES=.*/ROLES=\"$ROLES_ARG\"/" "$BOOT_CONF"
fi

# With no router (or other DHCP server) on its Ethernet cable, a Pi gives itself a
# 169.254... address, so Pis and a laptop joined by just a cable or a switch can
# find each other.  It gives that up when there's a router.  Takes effect on the
# next start; needs NetworkManager 1.52 (Debian 13), and older ones ignore it.
if [ -d /etc/NetworkManager ] ; then
    sudo mkdir -p /etc/NetworkManager/conf.d
    sudo tee /etc/NetworkManager/conf.d/derbynet.conf > /dev/null <<'EOF'
# Written by DerbyNet's installer/rpi/setup.sh
[connection-derbynet]
match-device=type:ethernet
# 4 is "fallback"
ipv4.link-local=4
EOF
fi

######## systemd units

step "Installing services"
sudo tee /etc/systemd/system/derbynet-roles.service > /dev/null <<'EOF'
[Unit]
Description=Apply DerbyNet roles from derbynet.conf
After=local-fs.target
# Decide whether to announce this Pi as a server before avahi starts
Before=avahi-daemon.service nginx.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/bin/derbynet-pi apply

[Install]
WantedBy=multi-user.target
EOF
sudo tee /etc/systemd/system/derbynet-alias.service > /dev/null <<'EOF'
[Unit]
Description=Publish the DerbyNet server alias (e.g. derbynet.local) and say hello to devices
After=avahi-daemon.service network-online.target
Wants=avahi-daemon.service network-online.target

[Service]
ExecStart=/usr/local/bin/derbynet-pi alias
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
# From an earlier version of this script
if [ -f /etc/systemd/system/derbynet-hostname.service ] ; then
    sudo systemctl disable derbynet-hostname.service > /dev/null 2>&1 || true
    sudo rm -f /etc/systemd/system/derbynet-hostname.service
fi
for job in export sync ; do
    sudo tee /etc/systemd/system/derbynet-$job.service > /dev/null <<EOF
[Unit]
Description=DerbyNet standby copying ($job)
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/derbynet-pi $job
Nice=10
IOSchedulingClass=idle
EOF
    sudo tee /etc/systemd/system/derbynet-$job.timer > /dev/null <<EOF
[Unit]
Description=DerbyNet standby copying ($job), every 20 seconds

[Timer]
OnBootSec=30s
OnUnitInactiveSec=20s
AccuracySec=1s

[Install]
WantedBy=timers.target
EOF
done
sudo tee /etc/systemd/system/derbynet-timer.service > /dev/null <<'EOF'
[Unit]
Description=DerbyNet headless timer (the race timer on this Pi's USB serial port)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/bin/derbynet-pi timer
Restart=always
RestartSec=10
# Its own unprivileged user, allowed to use serial ports
DynamicUser=yes
SupplementaryGroups=dialout

[Install]
WantedBy=multi-user.target
EOF
sudo tee /etc/systemd/system/derbynet-go2rtc.service > /dev/null <<'EOF'
[Unit]
Description=DerbyNet video hub: go2rtc, re-serving network (RTSP) cameras
After=network-online.target
Wants=network-online.target

[Service]
User=derbynet-video
ExecStart=/usr/local/bin/go2rtc -config /etc/derbynet-video/go2rtc.yaml
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo tee /etc/systemd/system/derbynet-video-sync.service > /dev/null <<'EOF'
[Unit]
Description=DerbyNet video hub: fetch the network cameras from DerbyNet's Settings
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/derbynet-pi video-sync
EOF
sudo tee /etc/systemd/system/derbynet-video-sync.timer > /dev/null <<'EOF'
[Unit]
Description=DerbyNet video hub: fetch the network cameras, every 15 seconds

[Timer]
OnBootSec=10s
OnUnitInactiveSec=15s
AccuracySec=1s

[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable derbynet-roles.service

######## Desktop session

if [ $HAVE_DESKTOP -eq 1 ] ; then
    step "Setting up the desktop session for $ME"
    mkdir -p "$HOME/.config/autostart"
    cat > "$HOME/.config/autostart/derbynet.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Version=1.0
Name=DerbyNet
Comment=Starts the kiosk browser, per ROLES in derbynet.conf
Exec=/usr/local/bin/derbynet-pi desktop
X-GNOME-Autostart-enabled=true
EOF
    if command -v raspi-config > /dev/null ; then
        sudo raspi-config nonint do_boot_behaviour B4   # desktop, logged in automatically
        sudo raspi-config nonint do_blanking 1          # no screen blanking
    else
        echo "raspi-config not found: enable desktop autologin and disable screen blanking by hand."
    fi
else
    step "No desktop installed"
    echo "This is Raspberry Pi OS Lite, so only the server, standby, timer and video roles will work."
fi

######## Apply

step "Applying roles"
sudo /usr/local/bin/derbynet-pi apply
sudo systemctl reload-or-restart "$(systemctl list-unit-files --type=service --no-legend 'php*-fpm.service' | awk '{print $1}' | sort -V | tail -n 1)" || true
if systemctl is-active -q nginx ; then
    sudo systemctl reload nginx
fi

echo
/usr/local/bin/derbynet-pi status || true
cat <<EOF

Setup complete.  Reboot to start:   sudo reboot

To change what this Pi does, edit ROLES in $BOOT_CONF (on the SD card's
boot partition, which you can also edit from Windows or a Mac), then reboot.
Check on it any time with:   derbynet-pi status    (or: derbynet-pi doctor)
EOF
