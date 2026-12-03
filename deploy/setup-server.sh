#!/usr/bin/env bash
# Prepares a fresh Ubuntu or Debian server to run Testudo. Safe to run again.
#
# First run, while root can still log in:
#   ssh root@SERVER 'bash -s' < deploy/setup-server.sh
# Later runs, after this script has switched root login off:
#   ssh deploy@SERVER 'sudo bash -s' < deploy/setup-server.sh
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get -y -o Dpkg::Options::=--force-confold upgrade
apt-get -y install unattended-upgrades ca-certificates curl
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF

if ! grep -q '^/swapfile ' /etc/fstab; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker > /dev/null; then
  . /etc/os-release
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get -y install docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi

if ! id deploy > /dev/null 2>&1; then
  adduser --disabled-password --gecos "" deploy
fi
usermod -aG sudo,docker deploy
echo 'deploy ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/deploy
chmod 440 /etc/sudoers.d/deploy

# Copied once only, so keys added to the deploy user later survive a rerun.
if [ ! -e /home/deploy/.ssh/authorized_keys ]; then
  install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
  install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
fi

if [ ! -s /home/deploy/.ssh/authorized_keys ]; then
  echo "The deploy user has no SSH key, so root and password login stay on." >&2
  exit 1
fi

# sshd takes the first value it reads, and the image ships 50-cloud-init.conf with
# password login on, so this file has to sort before it.
cat > /etc/ssh/sshd_config.d/00-testudo.conf <<'CONF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
CONF
sshd -t
systemctl reload ssh

if [ -e /var/run/reboot-required ]; then
  echo "Setup done. The server needs a reboot to finish its updates: sudo reboot"
else
  echo "Setup done."
fi
