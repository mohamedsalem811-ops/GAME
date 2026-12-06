#!/usr/bin/env bash
# One-time setup of the Wasly test server (Ubuntu 24.04). Run as root:
#   WASLY_SSH_KEY="ssh-ed25519 AAAA... you@pc" bash bootstrap.sh
# Safe to run again. It never prints secrets.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Run as root"; exit 1; fi
if [ -z "${WASLY_SSH_KEY:-}" ]; then echo "Set WASLY_SSH_KEY to your PUBLIC key (the .pub file)"; exit 1; fi
case "$WASLY_SSH_KEY" in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;; *) echo "WASLY_SSH_KEY does not look like a public key"; exit 1;; esac

echo "== 1/6 Updates, hostname, time zone"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q full-upgrade
hostnamectl set-hostname test-01.wasl.com.ly
timedatectl set-timezone Africa/Tripoli

echo "== 2/6 User 'wasly' with your SSH key"
id wasly >/dev/null 2>&1 || adduser --disabled-password --gecos "" wasly
usermod -aG sudo wasly
install -d -m 700 -o wasly -g wasly /home/wasly/.ssh
touch /home/wasly/.ssh/authorized_keys
grep -qxF "$WASLY_SSH_KEY" /home/wasly/.ssh/authorized_keys || echo "$WASLY_SSH_KEY" >> /home/wasly/.ssh/authorized_keys
chown wasly:wasly /home/wasly/.ssh/authorized_keys && chmod 600 /home/wasly/.ssh/authorized_keys
# Passwordless sudo for docker-free admin tasks would weaken security; wasly gets a sudo password instead.
if ! passwd -S wasly | grep -q ' P '; then echo "Choose a sudo password for user wasly:"; passwd wasly; fi

echo "== 3/6 Firewall and brute-force protection"
apt-get -y -q install ufw fail2ban unattended-upgrades
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable
systemctl enable --now fail2ban
echo 'APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";' > /etc/apt/apt.conf.d/20auto-upgrades

echo "== 4/6 Docker"
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi
usermod -aG docker wasly

echo "== 5/6 App folder and secrets (/opt/wasly/.env)"
install -d -m 750 -o wasly -g wasly /opt/wasly
if [ ! -f /opt/wasly/.env ]; then
  umask 077
  cat > /opt/wasly/.env <<ENV
# Wasly test server settings. Edit RESALA_API_KEY, RESALA_SENDER and SUPER_ADMIN_PHONE; leave the rest.
API_DOMAIN=api-test.wasl.com.ly
ADMIN_DOMAIN=admin-test.wasl.com.ly
TRACK_DOMAIN=track-test.wasl.com.ly
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_ACCESS_SECRET=$(openssl rand -hex 32)
JWT_REFRESH_SECRET=$(openssl rand -hex 32)
SUPER_ADMIN_PHONE=0910000000
SMS_PROVIDER=resala
RESALA_API_KEY=
RESALA_SENDER=
ENV
  chown wasly:wasly /opt/wasly/.env
fi

echo "== 6/6 Turn off password and root SSH logins"
cat > /etc/ssh/sshd_config.d/10-wasly.conf <<'SSHD'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
SSHD
sshd -t && systemctl restart ssh

echo "== Deploy key for GitHub Actions"
if [ ! -f /root/wasly-deploy-key ]; then
  ssh-keygen -q -t ed25519 -N "" -C "github-deploy" -f /root/wasly-deploy-key
  cat /root/wasly-deploy-key.pub >> /home/wasly/.ssh/authorized_keys
fi
IP=$(hostname -I | cut -d' ' -f1)

echo
echo "================ DONE ================"
echo "Log in from now on with:  ssh wasly@$IP"
echo
echo "Add these 3 secrets in GitHub: repository Settings > Secrets and variables > Actions > New repository secret"
echo
echo "1) DEPLOY_HOST"
echo "$IP"
echo
echo "2) DEPLOY_KNOWN_HOSTS"
echo "$IP $(cut -d' ' -f1-2 /etc/ssh/ssh_host_ed25519_key.pub)"
echo
echo "3) DEPLOY_SSH_KEY   (copy everything including the BEGIN and END lines)"
cat /root/wasly-deploy-key
echo
echo "Then edit /opt/wasly/.env (sudo nano /opt/wasly/.env):"
echo "  RESALA_API_KEY=   your key from the Resala dashboard (API > Create key)"
echo "  SUPER_ADMIN_PHONE=   your own mobile number (the login code is sent there)"
echo "After copying the key into GitHub, delete it here:  sudo rm /root/wasly-deploy-key"
echo "Finally restart the server once:  sudo reboot"
