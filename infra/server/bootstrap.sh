#!/usr/bin/env bash
# One-time setup of a Wasly server (Ubuntu 24.04). Run as root:
#   WASLY_SSH_KEY="ssh-ed25519 AAAA... you@pc" bash bootstrap.sh                          (test server)
#   WASLY_ENV=production WASLY_SSH_KEY="ssh-ed25519 AAAA... you@pc" bash bootstrap.sh     (production)
# Safe to run again. It never prints secrets.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Run as root"; exit 1; fi
if [ -z "${WASLY_SSH_KEY:-}" ]; then echo "Set WASLY_SSH_KEY to your PUBLIC key (the .pub file)"; exit 1; fi
WASLY_ENV=${WASLY_ENV:-test}
case "$WASLY_ENV" in test|production) ;; *) echo "WASLY_ENV must be test or production"; exit 1;; esac
case "$WASLY_SSH_KEY" in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;; *) echo "WASLY_SSH_KEY does not look like a public key"; exit 1;; esac

echo "== 1/6 Updates, hostname, time zone"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q full-upgrade
if [ "$WASLY_ENV" = production ]; then hostnamectl set-hostname app-01.wasl.com.ly; else hostnamectl set-hostname test-01.wasl.com.ly; fi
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
  if [ "$WASLY_ENV" = production ]; then
    cat > /opt/wasly/.env <<ENV
# Wasly PRODUCTION settings. Fill in every empty value; production-check.sh lists what is missing.
WASLY_ENV=production
API_DOMAIN=api.wasl.com.ly
ADMIN_DOMAIN=admin.wasl.com.ly
TRACK_DOMAIN=wasl.com.ly
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_ACCESS_SECRET=$(openssl rand -hex 32)
SUPER_ADMIN_PHONE=
SMS_PROVIDER=resala
RESALA_API_KEY=
RESALA_SENDER=
RESALA_TEST_MODE=false
GOOGLE_MAPS_API_KEY=
MAP_TILE_URL=
MAP_TILE_ATTRIBUTION=
# WhatsApp (Meta). Empty: everything goes by text message.
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCOUNT_ID=
WHATSAPP_APP_ID=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_APP_SECRET=
WHATSAPP_VERIFY_TOKEN=
# Off-site backups (see docs/production.md), for example:
# RCLONE_CONFIG_OFFSITE_TYPE=s3
# RCLONE_CONFIG_OFFSITE_PROVIDER=...
# RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID=...
# RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY=...
# RCLONE_CONFIG_OFFSITE_ENDPOINT=...
# OFFSITE_PATH=wasly-backups
ENV
  else
    cat > /opt/wasly/.env <<ENV
# Wasly test server settings. Edit RESALA_API_KEY, RESALA_SENDER and SUPER_ADMIN_PHONE; leave the rest.
WASLY_ENV=test
API_DOMAIN=api-test.wasl.com.ly
ADMIN_DOMAIN=admin-test.wasl.com.ly
TRACK_DOMAIN=track-test.wasl.com.ly
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_ACCESS_SECRET=$(openssl rand -hex 32)
SUPER_ADMIN_PHONE=0910000000
SMS_PROVIDER=resala
RESALA_API_KEY=
RESALA_SENDER=
ENV
  fi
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
if [ "$WASLY_ENV" = production ]; then
  echo "Add these 3 secrets in GitHub: repository Settings > Environments > production > Add environment secret"
else
  echo "Add these 3 secrets in GitHub: repository Settings > Secrets and variables > Actions > New repository secret"
fi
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
