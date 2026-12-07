# Test server setup (Libyan Spider VPS)

Server: Araneae Native VPS (2 vCPU, 4 GB RAM, 40 GB), Ubuntu 24.04 LTS.
**Never paste passwords, API keys or private keys into chat, issues or code.**

## 1. DNS (wasl.com.ly domain panel)

Add three A records pointing to the server's IP address:

| Name | Used for |
| --- | --- |
| `api-test` | API (the mobile test builds use `https://api-test.wasl.com.ly`) |
| `admin-test` | Staff dashboard |
| `track-test` | Customer pages: the pin link and order tracking |

## 2. Your own SSH key (on your Windows PC, PowerShell)

```powershell
ssh-keygen -t ed25519            # press Enter for every question
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

Copy the printed line (it starts with `ssh-ed25519`). It is the **public** key and safe to share.

## 3. Run the setup script on the server

In the Libyan Spider panel, check that the server firewall (جدار الحماية) allows ports 22, 80 and 443.

From PowerShell, log in as root with the password from Libyan Spider:

```powershell
ssh root@<server-ip>
```

Then on the server:

```bash
nano bootstrap.sh      # paste the whole of infra/server/bootstrap.sh, then Ctrl+O, Enter, Ctrl+X
WASLY_SSH_KEY="ssh-ed25519 AAAA...your line..." bash bootstrap.sh
```

The script updates the system, sets the hostname to `test-01.wasl.com.ly`, creates the user `wasly` with your key, turns on the firewall and Fail2ban, installs Docker, creates `/opt/wasly/.env` with random passwords, and turns off password and root logins. It asks you once for a sudo password for `wasly`.

At the end it prints three values. Add each as a GitHub secret (repository **Settings → Secrets and variables → Actions → New repository secret**): `DEPLOY_HOST`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_SSH_KEY`. Then:

```bash
sudo nano /opt/wasly/.env      # set RESALA_API_KEY and SUPER_ADMIN_PHONE (your mobile)
sudo rm /root/wasly-deploy-key
sudo reboot
```

From now on, log in with `ssh wasly@<server-ip>` (root and passwords are off).

## 4. Deploy

GitHub Actions deploys on every push to the default branch, or by hand: **Actions → Deploy test server → Run workflow**. It builds the images, copies them to the server, starts everything with Docker Compose, and checks the API health. Caddy gets HTTPS certificates automatically once DNS points at the server.

Then open `https://admin-test.wasl.com.ly` and log in with `SUPER_ADMIN_PHONE`; the code arrives by SMS from Resala.

## Day to day

```bash
cd /opt/wasly
docker compose ps                 # what is running
docker compose logs -f api        # API logs
ls backups/                       # daily database backups (03:30, kept 14 days)
```
