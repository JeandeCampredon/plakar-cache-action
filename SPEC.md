# plakar-cache — GitHub Action Specification

Drop-in replacement for `actions/cache` powered by [Plakar](https://plakar.io/).
Exploits Plakar's native deduplication to eliminate redundant transfers — only the delta is synced.

## Why

`actions/cache` compresses and uploads the **entire** cache as a tar archive on every save. For a 2 GB monorepo cache (node_modules + NuGet), that means ~4 min of wasted CI time per run. Plakar snapshots are deduplicated: after the initial push, subsequent saves only transfer changed chunks — typically a few MB.

## Architecture: Dual-Tier Storage

### Tier 0 — Zero Config (GitHub Cache API)

**No setup required.** Uses the same GitHub Actions cache API as `actions/cache`, but stores Plakar packs instead of monolithic tar archives. The user changes one line (`uses:`) and gets immediate gains.

Instead of uploading a single 2 GB archive, `plakar-cache` stores deduplicated **packs** (groups of content-addressed chunks) as individual cache entries. On restore, only the index + missing packs are fetched. On save, only new packs are pushed.

**Why it's still faster on the same throttled API (125 MB/s):**

| Scenario | actions/cache (2 GB) | plakar-cache tier 0 |
|---|---|---|
| Save — nothing changed | Retar + reupload 2 GB = **~4 min** | Same snapshot → **skip (0s)** |
| Save — 1 package added | Retar + reupload 2 GB = **~4 min** | ~5 MB new packs = **~1s** |
| Save — cold (first run) | Tar + upload 2 GB = **~4 min** | Chunked upload 2 GB = **~3-4 min** (comparable) |
| Restore — warm | Download + untar 2 GB = **~2 min** | Index + all packs = **~2 min** (comparable) |

The gain is **asymmetric**: cold runs are similar, but warm runs (95% of CI) are near-instant.

**Constraints:**

- 10 GB per repo limit — mitigated by dedup (2 GB raw → ~800 MB in packs)
- 7-day eviction on untouched entries — packs are "touched" on every restore, keeping them alive
- API overhead — ~200ms per pack call, sequential. With 30 packs = ~6s. Negligible vs. the minutes saved.

### Tier 1 — Bring Your Own Storage (BYOS)

For teams that want to lift GitHub's limits (10 GB cap, 7-day eviction, 125 MB/s throughput).
Supports **Azure Blob Storage** and any **S3-compatible** provider (AWS, GCP, Scaleway, MinIO, Cloudflare R2…).

**Benefits over tier 0:**

- Intra-datacenter network (runner ↔ Azure Blob = free, ~1+ GB/s)
- Unlimited cache size
- Custom retention policies
- Cold runs are also fast (no 125 MB/s cap)

## Inputs

### Common inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `path` | Yes | | Paths to cache (multiline, same as `actions/cache`) |
| `key` | Yes | | Cache key (e.g. `Linux-bun-${{ hashFiles('bun.lock') }}`) |
| `restore-keys` | | | Fallback prefix keys (newline-separated) |
| `save` | | `true` | `true` or `false` (restore-only) |
| `pack-size` | | `25` | Target pack size in MB (see Pack Sizing) |
| `plakar-version` | | `latest` | Plakar binary version to install |

### Storage inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `storage-backend` | | `github` | `github`, `azure`, or `s3` |

When `storage-backend` is omitted or set to `github`, **no other storage inputs are needed**.

#### Azure backend (`storage-backend: azure`)

| Input | Required | Description |
|---|---|---|
| `azure-connection-string` | Yes* | Azure Blob Storage connection string |
| `azure-container` | | Container name (default: `plakar-cache`) |

*Or use Workload Identity Federation (OIDC) — see Auth section.

#### S3 backend (`storage-backend: s3`)

| Input | Required | Description |
|---|---|---|
| `s3-endpoint` | Yes | S3-compatible endpoint URL |
| `s3-bucket` | Yes | Bucket name |
| `s3-region` | | Region (default: `us-east-1`) |
| `s3-access-key-id` | Yes | Access key |
| `s3-secret-access-key` | Yes | Secret key |

## Outputs

| Output | Description |
|---|---|
| `cache-hit` | `true` if exact `key` matched |
| `cache-matched-key` | The key that was actually restored (exact or prefix match) |
| `cache-restored` | `true` if any cache was restored |
| `cache-size` | Size of data transferred |
| `dedup-ratio` | Deduplication ratio (e.g. `4.2x`) |

## Pack sizing

The `pack-size` input controls the target size of each data pack in MB. It directly affects the tradeoff between cache entry count and dedup granularity.

| `pack-size` | Packs for 2 GB | API overhead (~200ms/call) | Best for |
|---|---|---|---|
| `10` | ~80 | ~16s | Tier 1 — fast network, max dedup granularity |
| `25` (default) | ~30 | ~6s | Balanced — works well for both tiers |
| `50` | ~15 | ~3s | Tier 0 with large caches — fewer entries |
| `100` | ~8 | ~2s | Very large caches on tier 0 |

**Guidance:**
- Tier 0: prefer 25-50 MB to stay under GitHub's entry limits
- Tier 1: prefer 10-25 MB to maximize dedup savings
- Default of 25 MB works well for both tiers up to ~5 GB of cache

## Tier 0 internals: Plakar and GitHub Cache API

### Storage layout

```
Cache entries in GitHub:
  plakar/index/<cache-key>              → Snapshot index (~KB)
  plakar/pack/<sha256>                  → Deduplicated data pack (pack-size MB)
  plakar/pack/<sha256>                  → ...
```

### How it works

The action uses a **local staging directory** as intermediary between Plakar and the GitHub cache API:

```
+---------------+     +--------------------+     +--------------------+
|  Plakar CLI   | <-> |  Local staging     | <-> |  GitHub Cache API  |
|  (snapshot,   |     |  ~/.plakar-stage/  |     |  (@actions/cache   |
|   dedup)      |     |  index + packs     |     |   toolkit)         |
+---------------+     +--------------------+     +--------------------+
```

### Restore flow

1. Fetch index entry for `key` (or iterate `restore-keys` prefixes)
2. Read index -> list of required pack hashes
3. For each pack, fetch from cache API -> staging dir
4. `plakar restore` from staging -> reassemble files into `path`

### Save flow (post-job)

1. Skip if `cache-hit: true` and no files changed
2. `plakar snapshot` the `path` -> produces packs in staging dir
3. Diff against last snapshot -> identify new/changed packs only
4. Upload only new packs to cache API
5. Upload updated index entry keyed by `key`

## Usage

### Tier 0 — Zero config

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.bun/install/cache
    key: ${{ runner.os }}-bun-${{ hashFiles('**/bun.lock') }}
    restore-keys: ${{ runner.os }}-bun-
```

### Tier 0 — Large cache, fewer packs

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.nuget/packages
    key: nuget-${{ hashFiles('Directory.Packages.props', '**/*.csproj') }}
    restore-keys: nuget-
    pack-size: 50
```

### Tier 1 — Azure

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.nuget/packages
    key: nuget-${{ hashFiles('Directory.Packages.props', '**/*.csproj', 'nuget.config') }}
    restore-keys: nuget-
    storage-backend: azure
    azure-connection-string: ${{ secrets.AZURE_STORAGE_CS }}
    pack-size: 10
```

### Tier 1 — S3

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.bun/install/cache
    key: bun-${{ hashFiles('bun.lock') }}
    restore-keys: bun-
    storage-backend: s3
    s3-endpoint: https://s3.fr-par.scw.cloud
    s3-bucket: ci-cache
    s3-region: fr-par
    s3-access-key-id: ${{ secrets.SCW_ACCESS_KEY }}
    s3-secret-access-key: ${{ secrets.SCW_SECRET_KEY }}
```

### Restore-only

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.nuget/packages
    key: nuget-${{ hashFiles('Directory.Packages.props') }}
    restore-keys: nuget-
    save: false
```

## Auth patterns

### GitHub cache API (tier 0)

Automatic — uses `ACTIONS_CACHE_URL` and `ACTIONS_RUNTIME_TOKEN` injected by GitHub. No secrets needed.

### Azure — Connection string

Store as a repo/org secret.

### Azure — Workload Identity Federation (OIDC)

No secrets to rotate.

```yaml
permissions:
  id-token: write

steps:
  - uses: azure/login@v2
    with:
      client-id: ${{ secrets.AZURE_CLIENT_ID }}
      tenant-id: ${{ secrets.AZURE_TENANT_ID }}
      subscription-id: ${{ secrets.AZURE_SUBSCRIPTION_ID }}

  - uses: plakar/cache@v1
    with:
      path: ~/.nuget/packages
      key: nuget-${{ hashFiles('Directory.Packages.props') }}
      storage-backend: azure
      azure-container: plakar-cache
```

### S3 — Access key / Secret key

Standard approach for all S3-compatible providers.

## Cleanup / eviction

### Tier 0 (GitHub)

- GitHub auto-evicts entries not accessed in 7 days
- Packs are "touched" on every restore, keeping active caches alive
- Orphaned packs from old keys naturally expire
- 10 GB repo limit — dedup reduces actual footprint 3-5x

### Tier 1 (BYOS)

- **Azure**: lifecycle management policy — auto-delete blobs not modified in 14 days
- **S3**: lifecycle rule — same principle

## Cost estimates

### Tier 0 — GitHub

**Free.** Uses the existing cache quota (10 GB/repo). Dedup means you consume far less than `actions/cache` would.

### Tier 1 — Azure Blob Storage (~50 runs/day)

| Item | Estimate |
|---|---|
| Storage (2 GB deduped -> ~800 MB) | ~0.02 EUR/month |
| Transactions | ~0.07 EUR/month |
| Network (intra-Azure, same region) | Free |
| **Total** | **< 0.10 EUR/month** |

### Tier 1 — Scaleway Object Storage

**Free** under the 75 GB storage + 75 GB transfer free tier.

## Implementation plan

### Phase 1 — MVP (tier 0)

1. Composite action: install Plakar binary, cache it via tool-cache
2. Local staging dir: Plakar writes packs to `~/.plakar-stage/`, action syncs packs to/from GitHub cache API via `@actions/cache` toolkit
3. Restore: fetch index -> fetch packs sequentially -> `plakar restore`
4. Post-job save: `plakar snapshot` -> diff -> upload new packs only
5. `restore-keys` prefix matching via index naming convention

### Phase 2 — BYOS backends

6. Azure Blob Storage backend
7. S3-compatible backend (native Plakar support)
8. OIDC / Workload Identity Federation for Azure

### Phase 3 — Polish

9. Observability: job summary with timing, transfer size, dedup ratio
10. `plakar/cache/save` and `plakar/cache/restore` as separate actions
11. Documentation + GitHub Marketplace publication

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| GitHub cache API rate limits (429s) | Tier 0 fails | Retry with backoff; increase `pack-size` to reduce entry count |
| GitHub changes cache API | Tier 0 breaks | Uses official `@actions/cache` toolkit; tier 1 unaffected |
| Plakar binary install time | ~5s first run | Cache via tool-cache; single static binary ~15 MB |
| 10 GB repo limit on tier 0 | Cache eviction | Dedup reduces footprint; log warnings approaching limit |
| Packs evicted after 7 days idle | Silent cache miss | Packs touched on restore; verify behavior in testing |

## Success metrics

- **Time saved per run**: 80% reduction on warm cache (4 min -> <30s)
- **Adoption friction**: tier 0 = change one `uses:` line, zero secrets
- **Storage efficiency**: dedup ratio >3:1 on typical monorepo caches
