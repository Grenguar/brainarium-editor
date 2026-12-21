# Brainarium cloud vaults on AWS Fargate

This deploys [ADR-008](../../docs/adr/008-cloud-vaults-s3-fargate.md): your vaults live in one S3 bucket and are served by a single Fargate task that only your tailnet can reach.

```text
 iPhone / iPad / Mac browser ─┐                          ┌─ web  127.0.0.1:4477 (UI + API + sync) ─┐
 Desktop "Sync with cloud" ───┼─ tailnet ─► tailscale ───┤                                         ├─ /data ─ S3 Files ─► S3 bucket
 Claude Code / Codex / Hermes ┘  :443      tag:brainarium └─ mcp  127.0.0.1:4480 (/mcp/<vault>) ────┘          (versioned, 90 days)
```

- **Storage.** The bucket is `brainarium-vaults-<account>-eu-west-1`.
  - Every folder under `vaults/` is one vault.
  - S3 Files mounts the bucket into the task as an ordinary folder, and writes reach S3 within about a minute.
  - Bucket versioning keeps every overwritten or deleted file for 90 days. No role in the stack can delete versions.
- **Compute.** One Fargate task with 0.5 vCPU and 1 GB on Graviton Spot runs three containers:
  - `tailscale`: a userspace node that terminates HTTPS;
  - `web`: `brainarium-server` with the web client;
  - `mcp`: `brainarium-mcp --http`.
- **Network.** The task has no inbound security-group rules, no load balancer, and no public DNS name. Its public IPv4 is used only for outbound connections (Tailscale, ECR, AWS APIs), which is cheaper than a NAT gateway.
- **Cost.** About $9 a month:

  | Item                    | Per month |
  | ----------------------- | --------- |
  | Spot compute            | ~$4.5     |
  | Public IPv4             | ~$3.65    |
  | S3, S3 Files, logs, ECR | ~$1       |

  Set `CapacityProvider=FARGATE` to avoid Spot interruptions; compute then costs about $14.

## Who can reach what

| Caller                              | Path                              | Identity                                                                                           | Access                                   |
| ----------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Your browser on any of your devices | `https://brainarium.<tailnet>/`   | `Tailscale-User-Login`, which `tailscale serve` sets and the server checks against `AllowedLogins` | Read and edit every vault, create vaults |
| Brainarium desktop (folder sync)    | `/api/v/<vault>/sync/…`           | Same login                                                                                         | Sync linked folders                      |
| Claude Code or Codex on your Mac    | `/mcp/<vault>`, `/mcp/ro/<vault>` | Same login                                                                                         | Read-write, or read-only on `/ro/`       |
| Hermes and other tagged agent hosts | `/mcp/<vault>`, `/mcp/ro/<vault>` | `Authorization: Bearer <token>`. Tailscale sends no login for tagged nodes                         | Only the scope and vaults in its token   |

The tailnet policy decides which devices can open a connection at all. The servers then check every request again.

MCP tools keep all their rules:

- writes are version-checked;
- there is no delete, rename, shell, or network access;
- hidden paths, `.brainarium`, and symlinks are refused.

What this does **not** protect against is an agent you gave `rw` writing bad content. That is what the S3 version history is for (see Restore below).

## First deployment

Run everything from the repository root on your Mac, with `AWS_PROFILE=my-profile` and Docker running.

1. **Tailnet policy.** Merge [`tailscale-policy.hujson`](tailscale-policy.hujson) in the admin console.
2. **Tailscale auth.** The key is used only for the node's first login; after that the node runs on its saved state. Use either:
   - **An OAuth client** (does not expire): admin console → Settings → Trust credentials → OAuth client, with the _Auth Keys → Write_ scope and the tag `tag:brainarium`. Store its secret in SSM with a suffix:

     ```sh
     read -rs TS_SECRET && aws ssm put-parameter --profile my-profile --region eu-west-1 \
       --type SecureString --name /brainarium/ts_authkey \
       --value "${TS_SECRET}?ephemeral=false&preauthorized=true" && unset TS_SECRET
     ```

   - **An auth key** (simpler, expires after at most 90 days): Settings → Keys → Generate auth key, _Reusable_ on, _Ephemeral_ off, tag `tag:brainarium`. Store it **without** a suffix:

     ```sh
     read -rs TS_KEY && aws ssm put-parameter --profile my-profile --region eu-west-1 \
       --type SecureString --name /brainarium/ts_authkey --value "$TS_KEY" && unset TS_KEY
     ```

     An expired key matters only if the node's state is lost; then store a new one with `--overwrite`.

   Type secrets at the prompt; do not paste them into chat or shell history.
3. **MCP tokens.** Start with an empty list, then issue one token per agent host. Each script run prints the token once:

   ```sh
   aws ssm put-parameter --profile my-profile --region eu-west-1 --type SecureString \
     --name /brainarium/mcp_tokens --value '[]'
   AWS_PROFILE=my-profile deploy/aws/new-mcp-token.sh my-agent rw notes
   ```

4. **Deploy.**
   - The first run creates the stack with no task, builds both images for ARM64, pushes them, and then starts the task:

     ```sh
     PARAMETERS="TailnetDomain=<tailnet>.ts.net AllowedLogins=you@github" \
       AWS_PROFILE=my-profile deploy/aws/deploy.sh
     ```

   - `TailnetDomain` is your tailnet's MagicDNS domain (Tailscale admin console → DNS). `AllowedLogins` is a comma-separated list of the Tailscale logins that may use the web client, sync, and MCP. Neither has a default.
   - Run the same command again for every update. A redeploy restarts the task, which takes about a minute.
   - If the region is at its VPC limit (5 by default), run in an existing VPC whose subnets route to an internet gateway, such as the default VPC. Pass the same `PARAMETERS` on every later run:

     ```sh
     PARAMETERS="TailnetDomain=<tailnet>.ts.net AllowedLogins=you@github ExistingVpcId=vpc-… ExistingSubnetA=subnet-… ExistingSubnetB=subnet-…" \
       AWS_PROFILE=my-profile deploy/aws/deploy.sh
     ```
5. **Add a vault.**
   - Create one in the browser with _New vault_, or link a desktop folder with _Sync with cloud_.
   - To upload an existing vault in one go:

     ```sh
     aws s3 sync ~/path/to/vault "s3://brainarium-vaults-$(aws sts get-caller-identity --profile my-profile --query Account --output text)-eu-west-1/vaults/notes/" \
       --profile my-profile --exclude '.brainarium/*' --exclude '*.DS_Store'
     ```

     Files uploaded straight to S3 appear in the task within seconds. Every file operation runs as root through the S3 Files access point, so the apps can edit these files even though S3 Files gives them its default `root:root 0644`.
6. **Phone.** Open `https://brainarium.<tailnet>.ts.net`, pick a vault, then choose Share → Add to Home Screen.

## Connecting agents

Use `/mcp/<vault>` for read-write access and `/mcp/ro/<vault>` for read-only.

**Claude Code (on your Mac)** is identified by your Tailscale login, so it needs no token:

```sh
claude mcp add --transport http brainarium https://brainarium.<tailnet>.ts.net/mcp/notes
claude mcp add --transport http brainarium-ro https://brainarium.<tailnet>.ts.net/mcp/ro/notes
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.brainarium]
url = "https://brainarium.<tailnet>.ts.net/mcp/notes"
```

**Hermes** (`~/.hermes/config.yaml` on the Hermes host, a tagged node):

```yaml
mcp_servers:
  brainarium:
    url: https://brainarium.<tailnet>.ts.net/mcp/notes
    headers:
      Authorization: Bearer ${BRAINARIUM_MCP_TOKEN}
```

Keep the token in Hermes's environment file rather than in the YAML, and check that your Hermes version expands `${…}` in headers.

**Ollama.** Ollama itself is not an MCP client. Connect the MCP to whichever client runs your Ollama models (for example `ollmcp`, `mcphost`, or Open WebUI's MCP support) using the same URL:

- on one of your own devices it needs no token;
- on a tagged machine it needs a token, sent as an `Authorization: Bearer` header.

## Operations

- **Logs:** `aws logs tail /ecs/brainarium --follow --profile my-profile --region eu-west-1`
- **Shell in a container (break-glass):**

  ```sh
  aws ecs execute-command --profile my-profile --region eu-west-1 --cluster brainarium \
    --task <task-id> --container web --interactive --command /bin/sh
  ```

- **Stop the task:** `AWS_PROFILE=my-profile deploy/aws/deploy.sh --stop`. The bucket and its vaults stay.
- **Restore a file:**

  ```sh
  aws s3api list-object-versions --bucket <bucket> --prefix vaults/notes/path.md
  aws s3api copy-object --bucket <bucket> --key vaults/notes/path.md \
    --copy-source "<bucket>/vaults/notes/path.md?versionId=<id>"
  ```

  The restored file appears in the task within seconds.

- **Revoke a token:** issue a new token under the same name (`new-mcp-token.sh` replaces the old grant), or edit `/brainarium/mcp_tokens` directly. Then restart the task with `aws ecs update-service --cluster brainarium --service brainarium --force-new-deployment`.

## Checks after the first deployment

- [ ] `nmap -Pn <task public IP>` shows no open ports.
- [ ] `https://brainarium.<tailnet>.ts.net` opens on your phone. A device outside the policy cannot connect.
- [ ] From Hermes, a request with its token can list files, and a request without it returns 401.
- [ ] A note edited in the browser appears in the bucket within about a minute: `aws s3 ls s3://<bucket>/vaults/notes/`.
- [ ] After `aws ecs stop-task` (simulating a Spot interruption), the replacement task comes back on the same Tailscale name with the same vaults.
- [ ] A file deleted in a vault is still listed by `list-object-versions`.

## Assumptions to confirm on the first deploy

These parts were not tested against real AWS before this was written:

- The Tailscale container keeps its node state in SSM via `--state=arn:aws:ssm:…`. If it does not, the node rejoins under a new name on every task start; the fallback is a state directory on the `/data` volume.
- `tailscale serve` forwards `/mcp/…` to the MCP with streaming intact.
- S3 Files syncs file deletions with `s3:DeleteObject` alone, without `DeleteObjectVersion`.
