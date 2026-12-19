#! /bin/bash
# Stands in for DerbyNet's setup.sh: uses sudo now and then, and takes a moment
set -e
echo "==> Installing packages"
printf 'progress 10%%\rprogress 100%%\n'
sudo true
sleep 2
git rev-parse HEAD | sudo tee /var/www/html/derbynet/inc/generated-commit-hash.inc > /dev/null
echo "==> Applying roles"
sudo /usr/local/bin/derbynet-pi apply
