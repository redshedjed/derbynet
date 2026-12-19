# A stand-in Raspberry Pi for tests: real SSH, sudo, avahi and derbynet-pi, with
# pretend hardware and services that a test can change (see /fake).
# Build from the repository's top directory.
FROM debian:bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
      openssh-server sudo iproute2 procps curl avahi-daemon avahi-utils \
 && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* \
 && useradd -m -s /bin/bash pi && echo 'pi:raspberry' | chpasswd && usermod -aG sudo pi \
 && useradd -m -s /bin/bash bob && echo 'bob:bobs-own' | chpasswd \
 && sed -i 's/^#*enable-dbus=.*/enable-dbus=no/; s/^rlimit/#rlimit/' /etc/avahi/avahi-daemon.conf \
 && rm -f /etc/avahi/services/* \
 && mkdir -p /run/sshd /boot/firmware /fake/units /fake/restarts /var/lib/derbynet-pi /var/www/html/derbynet/inc /etc/nginx/derbynet.d \
 && touch /boot/firmware/config.txt /usr/bin/labwc
COPY pi-manager/test/fake-pi/stub /usr/local/bin/stub
COPY installer/rpi/derbynet-pi /usr/local/bin/derbynet-pi
COPY pi-manager/test/fake-pi/start /start
RUN sed -i 's/\r$//' /usr/local/bin/stub /usr/local/bin/derbynet-pi /start \
 && chmod 755 /usr/local/bin/stub /usr/local/bin/derbynet-pi /start \
 && for c in systemctl vcgencmd ip iw cat ; do ln -s stub /usr/local/bin/$c ; done
CMD ["/start"]
