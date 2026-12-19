# A stand-in Raspberry Pi for tests: real SSH, sudo, avahi, git and derbynet-pi,
# with pretend hardware and services that a test can change (see /fake).
# Build from the repository's top directory.
FROM debian:trixie
RUN apt-get update && apt-get install -y --no-install-recommends \
      openssh-server sudo iproute2 iputils-ping procps curl git nano dbus avahi-daemon avahi-utils \
      labwc grim wayvnc wlrctl foot fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* \
 && useradd -m -s /bin/bash pi && echo 'pi:raspberry' | chpasswd && usermod -aG sudo pi \
 && useradd -m -s /bin/bash bob && echo 'bob:bobs-own' | chpasswd \
 && sed -i 's/^rlimit/#rlimit/' /etc/avahi/avahi-daemon.conf \
 && rm -f /etc/avahi/services/* \
 && mkdir -p /run/sshd /boot/firmware /fake/units /fake/restarts /var/lib/derbynet-pi /var/www/html/derbynet/inc /var/www/html/derbynet/local /etc/nginx/derbynet.d /etc/NetworkManager/system-connections \
 && touch /boot/firmware/config.txt
RUN printf "%s\n" "'RaceCrew' => array('password' => 'murphy'," "'RaceCoordinator' => array('password' => 'changed'," "'Administrator' => array('password' => 'backstage'," > /var/www/html/derbynet/local/config-roles.inc
# "GitHub" (/srv/origin.git), where to make new versions (/srv/work), and the
# Pi's own checkout
COPY pi-manager/test/fake-pi/setup.sh /srv/work/installer/rpi/setup.sh
RUN cd /srv/work && mkdir website && echo hello > website/index.php && echo 'ROLES="kiosk"' > installer/rpi/derbynet-pi.conf && sed -i 's/\r$//' installer/rpi/setup.sh \
 && git config --global user.name Test && git config --global user.email test@example.invalid \
 && git config --system --add safe.directory '*' \
 && git init -q -b master && git add -A \
 && GIT_AUTHOR_DATE=2026-01-01T00:00:00Z GIT_COMMITTER_DATE=2026-01-01T00:00:00Z git commit -qm 'First version' \
 && git clone -q --bare /srv/work /srv/origin.git && git remote add origin /srv/origin.git \
 && su pi -c 'git clone -q /srv/origin.git /home/pi/derbynet'
COPY installer/rpi/derbynet-pi pi-manager/test/fake-pi/stub pi-manager/test/fake-pi/web pi-manager/test/fake-pi/browser /usr/local/bin/
COPY pi-manager/test/fake-pi/start /start
RUN cd /usr/local/bin && sed -i 's/\r$//' stub web browser derbynet-pi /start \
 && chmod 755 stub web browser derbynet-pi /start \
 && for c in systemctl journalctl vcgencmd ip iw cat nmcli ; do ln -s stub $c ; done
CMD ["/start"]
