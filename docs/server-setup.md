# Test server setup (Libyan Spider VPS)

Server: Araneae Native VPS, 2 vCPU, 4 GB RAM, 40 GB disk, Ubuntu 24.04 LTS, no control panel.

Do these steps once, in order, from the VPS web console or over SSH as root. **Never paste the root password or private keys into chat, issues or code.**

## 1. Update and rename the server

```bash
apt update && apt -y full-upgrade
hostnamectl set-hostname test-01.wasl.com.ly
timedatectl set-timezone Africa/Tripoli
reboot
```

## 2. Create a deploy user with an SSH key

On **your own computer**, make a key if you don't have one: `ssh-keygen -t ed25519 -C "wasly"`.

On the server:

```bash
adduser --disabled-password --gecos "" wasly
usermod -aG sudo wasly
mkdir -p /home/wasly/.ssh
nano /home/wasly/.ssh/authorized_keys      # paste your PUBLIC key (the .pub file), one line
chown -R wasly:wasly /home/wasly/.ssh && chmod 700 /home/wasly/.ssh && chmod 600 /home/wasly/.ssh/authorized_keys
passwd wasly                               # password for sudo only
```

Check from your computer that `ssh wasly@<server-ip>` works **before** the next step.

## 3. Turn off password and root logins

```bash
cat > /etc/ssh/sshd_config.d/10-wasly.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
EOF
systemctl restart ssh
```

## 4. Firewall and brute-force protection

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
apt -y install fail2ban unattended-upgrades
systemctl enable --now fail2ban
dpkg-reconfigure -plow unattended-upgrades
```

## 5. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
usermod -aG docker wasly
```

Docker publishes ports past UFW, so in the compose files only the web server (ports 80/443) is published; the database and Redis stay on the internal Docker network.

## 6. DNS

At the wasl.com.ly domain panel, add A records pointing to the server's IP:

| Name | Used for |
| --- | --- |
| `api-test` | API (the mobile test builds use `https://api-test.wasl.com.ly`) |
| `admin-test` | Staff dashboard |
| `track-test` | Customer tracking page |

HTTPS certificates are issued automatically by the web server once these records point at the server.

## 7. Automatic deploys (next)

When steps 1–6 are done, the remaining pieces are added to this repository:

- a production compose file (API, admin, tracking page, PostgreSQL + PostGIS, Redis, MinIO, and Caddy for HTTPS);
- a GitHub Actions job that builds the images and deploys over SSH on every push to `main`;
- daily database backups copied off the server.

For that, add a separate deploy key: make a new key pair, put its public key in `/home/wasly/.ssh/authorized_keys`, and save the private key as the GitHub Actions secret `DEPLOY_SSH_KEY` (GitHub → repository Settings → Secrets and variables → Actions). Add the server IP as the secret `DEPLOY_HOST`.
