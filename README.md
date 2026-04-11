# plakar-cache

> Drop-in replacement for [`actions/cache`](https://github.com/actions/cache) powered by [Plakar](https://plakar.io/) deduplication.

Only the delta is synced — warm cache saves go from **~4 minutes to near-instant**.

> [!NOTE]
> This project is **vibe coded** — built with AI assistance using [Claude Code](https://claude.ai/code).

## Quick start

Replace `actions/cache` with `plakar/cache` — same inputs, same outputs, zero config:

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.bun/install/cache
    key: ${{ runner.os }}-bun-${{ hashFiles('**/bun.lock') }}
    restore-keys: |
      ${{ runner.os }}-bun-
```

## How it works

Instead of uploading a monolithic tar archive on every save, `plakar-cache` stores deduplicated **packs** (content-addressed chunks) as individual cache entries via the GitHub Cache API. After the initial cold run, subsequent saves only transfer the changed chunks.

| Scenario | actions/cache (2 GB) | plakar-cache |
|---|---|---|
| Save — nothing changed | Retar + reupload = **~4 min** | **skip (0s)** |
| Save — 1 package added | Retar + reupload = **~4 min** | **~1s** |
| Cold (first run) | **~4 min** | **~3-4 min** (comparable) |

See [SPEC.md](./SPEC.md) for the full architecture and specification.

## Inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `path` | Yes | | Paths to cache (newline-separated) |
| `key` | Yes | | Cache key |
| `restore-keys` | | | Fallback prefix keys (newline-separated) |
| `save` | | `true` | Set to `false` for restore-only |
| `pack-size` | | `25` | Target pack size in MB |
| `plakar-version` | | `latest` | Plakar binary version |
| `storage-backend` | | `github` | `github`, `azure`, or `s3` |

For Azure and S3 backend inputs, see [SPEC.md](./SPEC.md#storage-inputs).

## Outputs

| Output | Description |
|---|---|
| `cache-hit` | `true` if exact key matched |
| `cache-matched-key` | Key that was actually restored |
| `cache-restored` | `true` if any cache was restored |
| `cache-size` | Size of data transferred |
| `dedup-ratio` | Deduplication ratio (e.g. `4.2x`) |

## Examples

### Restore-only

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.nuget/packages
    key: nuget-${{ hashFiles('Directory.Packages.props') }}
    restore-keys: nuget-
    save: false
```

### Azure backend (Tier 1)

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.nuget/packages
    key: nuget-${{ hashFiles('**/*.csproj') }}
    storage-backend: azure
    azure-connection-string: ${{ secrets.AZURE_STORAGE_CS }}
    pack-size: 10
```

### S3 backend (Tier 1)

```yaml
- uses: plakar/cache@v1
  with:
    path: ~/.bun/install/cache
    key: bun-${{ hashFiles('bun.lock') }}
    storage-backend: s3
    s3-endpoint: https://s3.fr-par.scw.cloud
    s3-bucket: ci-cache
    s3-access-key-id: ${{ secrets.SCW_ACCESS_KEY }}
    s3-secret-access-key: ${{ secrets.SCW_SECRET_KEY }}
```

## Testing

### Unit tests

```bash
bun install
bun run test
```

### Integration test

Push to the repo and the `.github/workflows/test-action.yml` workflow will exercise the action end-to-end: cold cache, warm cache hit, restore-keys fallback, and save skip.

### Local development

```bash
bun install
bun run build        # TypeScript → lib/
bun run package      # ncc bundle → dist/
bun run all          # build + package
```

## License

[ISC](./LICENSE)
