# Self-hosting Brainarium on your tailnet

Status: guide for [ADR-007](adr/007-self-hosted-private-web-access.md), 2026-11-30.

For a managed alternative that keeps several vaults in S3 and runs on AWS Fargate with no host to maintain, see [ADR-008](adr/008-cloud-vaults-s3-fargate.md) and [`deploy/aws/`](../deploy/aws/README.md).

This sets up one always-on host that keeps the primary copy of a vault and serves it to your other devices. Nothing on it is reachable from the public internet.

```text
MacBook (Brainarium desktop, works offline) ── Syncthing over tailnet ──┐
Agents on any device ── ssh (Tailscale SSH) → brainarium-mcp stdio ─────┤
iPhone / iPad browser ── HTTPS via tailscale serve ─────────────────────┤
                                                                        ▼
                     host: vault/ · brainarium-server @127.0.0.1:4477 · restic → S3
```

- **Phones and tablets** open the web client. They keep no copy of the vault, so they cannot fork it.
- **Laptops** that need offline access keep a full copy through Syncthing and use the desktop app.
- **Agents** run `brainarium-mcp` on the host over ssh, so every write lands in the primary copy. Writes are version-checked, so an agent with stale context cannot overwrite your newer text.
- **Backups** are a separate step. Sync faithfully copies a bad edit or a deletion to every device, so it cannot replace a backup.

## Choose a host

| Host                           | Cost                                                                                       | Notes                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| EC2 `t4g.micro` (arm64, 1 GiB) | About $11/month in us-east-1: instance ~$6, 20 GB encrypted gp3 ~$1.60, public IPv4 ~$3.60 | Start here. Tailscale needs outbound internet only. Admin through SSM, with no inbound rules.               |
| Mac mini                       | One-off purchase                                                                           | Fast NVMe and no monthly bill. Migration is the same layout under launchd ([below](#moving-to-a-mac-mini)). |

## 1. Tailnet policy

In the Tailscale admin console:

1. Merge [deploy/tailscale/policy.example.hujson](../deploy/tailscale/policy.example.hujson) into the policy, with your login. This grants HTTPS (443), Syncthing (22000), and SSH as user `brainarium` to the host, from your devices only.
2. Turn on device approval, and Tailnet Lock if you can keep a signing device. Use MFA at your identity provider.
3. Do **not** enable Funnel for this host.

`tailscale serve` adds the `Tailscale-User-Login` header only for requests from user-owned devices. Requests from tagged devices carry no login, so the server refuses them.

## 2. EC2 instance

- Ubuntu 24.04 LTS arm64 on `t4g.micro`, with a 20 GB encrypted gp3 root volume.
- Require IMDSv2. Attach an instance role that can only write to the backup bucket (step 6).
- Security group: **no inbound rules**. Administer through SSM Session Manager.
- Add 2 GB of swap before building Rust on 1 GiB of RAM:

  ```sh
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
  ```

Then join the tailnet with SSH enabled and the host tag:

```sh
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --ssh --advertise-tags=tag:brainarium --hostname=brainarium
```

## 3. Accounts, folders, and binaries

```sh
sudo useradd --system --create-home --home-dir /var/lib/brainarium --shell /bin/sh brainarium
sudo install -d -o brainarium -g brainarium -m 0750 /srv/brainarium /srv/brainarium/vault
sudo install -d -o root -g root -m 0755 /opt/brainarium /opt/brainarium/bin /opt/brainarium/app
sudo install -d -o root -g brainarium -m 0750 /etc/brainarium
sudo apt-get install -y nodejs restic syncthing build-essential   # Node 24 from NodeSource if the distro lags
```

The web client and the server bundle are plain JavaScript, so build them on your laptop and copy them over. A 1 GiB instance is short on memory for webpack.

```sh
# On the laptop, in the repository
pnpm install --frozen-lockfile && pnpm run build:web && pnpm run build:server
rsync -a --delete dist/ brainarium:/tmp/brainarium-dist/   # then: sudo rsync -a --delete /tmp/brainarium-dist/ /opt/brainarium/app/dist/
```

The Rust indexer and MCP must be built for the host. Build them there with `rustup`:

```sh
cargo build --release --manifest-path rust/Cargo.toml
cargo build --release --manifest-path brainarium-mcp/Cargo.toml
sudo install -m 0755 rust/target/release/brainarium-indexer brainarium-mcp/target/release/brainarium-mcp /opt/brainarium/bin/
sudo install -m 0755 deploy/bin/brainarium-mcp-ro deploy/bin/brainarium-mcp-rw /opt/brainarium/bin/
```

## 4. brainarium-server

```sh
sudo install -m 0640 -g brainarium deploy/env/brainarium-server.env.example /etc/brainarium/server.env
sudoedit /etc/brainarium/server.env   # your login and your MagicDNS name
sudo install -m 0644 deploy/systemd/brainarium-server.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now brainarium-server
sudo tailscale serve --bg --https=443 http://127.0.0.1:4477
```

The unit runs as `brainarium` with a read-only system, can write only the vault and its own state directory, and may only use loopback addresses.

Open `https://brainarium.<your-tailnet>.ts.net` on your phone with Tailscale connected. In Safari, **Share → Add to Home Screen** gives it an app icon.

## 5. Syncthing between the laptop and the host

On the host, run Syncthing as `brainarium` with its GUI on localhost only:

```sh
sudo systemctl enable --now syncthing@brainarium
ssh -L 8384:127.0.0.1:8384 brainarium@brainarium   # GUI at http://localhost:8384
```

Configure the host's Syncthing as follows:

- **Listen addresses:** `tcp://<host-tailscale-ip>:22000, quic://<host-tailscale-ip>:22000`.
- **Global discovery, local discovery, relaying, and NAT traversal:** all off. Peers find each other by MagicDNS name.
- **Shared folder:** `/srv/brainarium/vault`, with **Staggered File Versioning** on.
- **Laptop device:** add it with the address `tcp://<laptop>.<your-tailnet>.ts.net:22000`.

On the laptop, add the host as a device with the address `tcp://brainarium.<your-tailnet>.ts.net:22000`, and share your vault folder.

Copy [deploy/syncthing/stignore.example](../deploy/syncthing/stignore.example) to `.stignore` in the vault root on both sides. It keeps the derived `.brainarium` graph cache local to each device.

When two devices change the same note before syncing, Syncthing keeps both, as `note.sync-conflict-<date>-<time>-<device>.md`. Brainarium labels these copies and links back to the original. Merge by hand, then move the copy to the Trash from the desktop app.

## 6. Backups

1. Create an S3 bucket with versioning on and, ideally, Object Lock. Give the instance role `s3:PutObject`, `s3:GetObject`, `s3:ListBucket` and `s3:DeleteObject` on that bucket only.
2. Store a restic password in `/etc/brainarium/restic-password` (mode 0640, group `brainarium`). Keep a copy in your password manager: without it the backup cannot be read.
3. Create `/etc/brainarium/restic.env`:

   ```sh
   RESTIC_REPOSITORY=s3:s3.amazonaws.com/<bucket>/brainarium
   RESTIC_PASSWORD_FILE=/etc/brainarium/restic-password
   ```

4. Initialize the repository, then enable the hourly timer:

   ```sh
   sudo -u brainarium sh -c 'set -a; . /etc/brainarium/restic.env; restic init'
   sudo install -m 0644 deploy/systemd/brainarium-backup.{service,timer} /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now brainarium-backup.timer
   ```

Try a restore into a scratch folder once (`restic restore latest --target /tmp/restore-test`). A backup you have never restored is untested.

## 7. Agents over MCP

Use Tailscale SSH: no keys to manage, and the policy decides who may connect. Register the MCP in each client on your devices:

```sh
claude mcp add brainarium -- ssh -T brainarium@brainarium /opt/brainarium/bin/brainarium-mcp-rw
# or, for exploratory or untrusted agents:
claude mcp add brainarium-ro -- ssh -T brainarium@brainarium /opt/brainarium/bin/brainarium-mcp-ro
```

Other stdio MCP clients take the same `command: ssh` with those arguments. An agent's write appears in open web clients within about a second, and on the laptop once Syncthing syncs.

## Checks after setup

- [ ] From outside the tailnet, `nmap -Pn <public-ip>` shows no open ports.
- [ ] `curl -sI http://127.0.0.1:4477/` on the host returns 403, because the identity header is missing.
- [ ] A device logged in as someone else, or a tagged device, gets 403.
- [ ] Edit a note on the phone while an agent edits it through the MCP. The second save shows the conflict panel and overwrites nothing.
- [ ] `restic snapshots` lists a snapshot from the last hour.

## Moving to a Mac mini

The layout is the same; only the service manager changes.

- **Tailscale:** install the open-source `tailscaled` (`brew install tailscale && sudo brew services start tailscale`) rather than the App Store app. It runs without a GUI session and supports Tailscale SSH.
- **Server:** use [deploy/launchd/com.brainarium.server.plist](../deploy/launchd/com.brainarium.server.plist) with your paths, then `tailscale serve` as above.
- **Syncthing and restic:** `brew install syncthing restic`. Schedule restic with a LaunchAgent or a `cron` entry.
- **Vault data:** move it with `restic restore latest`, or let Syncthing fill the new folder from the laptop. Retire the EC2 host only after the Mac mini has a fresh backup.
- **FileVault:** keep it on. After a power cut, the Mac waits at the login window until you unlock it. For planned reboots, `sudo fdesetup authrestart` reboots without that stop. Also turn on **Start up automatically after a power failure**.
