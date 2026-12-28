# Reference analysis: `minhdevtry/agy-byom`

**Reviewed:** public `main` checkout on 2026-12-28.
**Project credit:** Keshav Raj — Creative Mind Studios.

## Architecture observed

The reference is a Go CLI and loopback gateway, not a generic API-key form. Its configuration is a per-user JSON vault with provider/model records, enabled/hidden state, routing targets, fallback behavior, and secret-aware persistence. `serve` exposes a local API and UI; CLI commands and the running service share the same vault.

The Antigravity bridge has three separate integration surfaces:

1. **Desktop App 2.0:** a guarded environment hook routes only Antigravity-resolving child processes to the local endpoint.
2. **`agy` CLI:** sync writes `customModelsConfig.customModels` entries to the CLI settings file, selecting the supported object/array shape from the installed CLI version.
3. **Antigravity IDE:** sync merges user settings for the Cloud Code URL and language-server environment while preserving unrelated JSONC, backups, and user-owned keys.

The gateway injects BYOM models into Antigravity's catalog and role/experiment discovery endpoints while passing native model traffic through. It does not patch the Antigravity application binary.

## Control flow and safety patterns

- Provider/model changes validate input, save atomically to the user vault, notify a running gateway through a reload endpoint, and optionally apply Antigravity sync. If the gateway is offline, the next start reads the saved file.
- The documented CLI controls include `add-provider`, `presets`, `detect-local`, `settings`, `sync-antigravity`, `status`, `doctor`, `verify`, `fix`, `restart-antigravity`, `install`, `install-plugin`, `agy`, and config import/export. The reference did not have a generic `init`, `list`, or `add-model` command at the time reviewed; this project provides its own aliases for those workflows.
- `doctor` checks the vault, service endpoint, integration state, provider probes, and (optionally) the actual `agy models` picker list. `verify` reports which link in the gateway → app → catalog chain is missing. `fix` repairs only conditions it considers safe; it leaves unparsable user settings for manual attention.
- `restart-antigravity` asks before restarting unless explicitly given `--yes`, refuses to restart from a terminal inside the app, requests a normal close, waits for confirmed exit, relaunches with the gateway environment, retries early-exit cases, and waits for a catalog request. It does not use a blind force-kill as the normal path.
- Installers are OS-specific: a verified release installer or Go source build installs the binary, service, Antigravity integration, and plugin. Linux uses a systemd user service, macOS uses launchd, and Windows uses a user-level startup/supervisor flow.

## What CM AI Agent adds

- A first-party `cm-ai` CLI for `init`, `start`, `stop`, `status`, `list`, `health`, `add-model`, `remove-model`, `sync`, `doctor`, `fix`, `verify`, and safe `restart-antigravity` entrypoints.
- Health/list checks are local and do not send an inference request. `health --deep` is explicitly opt-in for AGY-BYOM diagnostics.
- Model sync is derived from the gateway's currently active model IDs instead of sending a fixed list of aliases. Endpoint/key checks produce actionable errors without printing key values.
- `stop` verifies that the PID file matches the PID reported by `/health` before requesting a graceful signal; it does not force-kill a mismatched process.
- The gateway keeps its own dashboard, local provider config, runtime checks, and Docker path. Host-loopback Docker publishing is guarded with same-origin checks. OS installers do not silently run privileged package-manager operations.
- The public static site includes a client-only config builder and an animated walkthrough; it makes no server request with values entered into the builder.

## Scope boundary

The source gateway and new CLI are owned by CM AI Agent. For Antigravity's actual environment hooks, settings-file ownership rules, catalog injection, and process-aware restart, `cm-ai` delegates to the official `agy-byom` executable instead of copying its implementation. When that optional executable is absent, the CLI explains the dependency and gives a safe manual restart fallback. This keeps the original project as an adapter dependency, not a copied codebase, and avoids claiming that a local model is in the Antigravity picker until verification says so.
