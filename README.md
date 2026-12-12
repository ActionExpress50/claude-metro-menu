# mod-metro-menu

A Metro Exodus-style "field journal" pane for Claude Code: session status, context left, cost, a journal of tool calls, the files you touched, rate limits, your projects and recent sessions, all in one panel beside the chat. Works in the terminal and in the desktop app's Code tab.

> **Česky v kostce:** Panel vedle chatu ve stylu Metro Exodus. Ukazuje model, větev, zbývající kontext („filtr masky"), cenu session, poslední volání nástrojů, upravené soubory, rate limity, projekty, poslední session a záložku SIGNAL (tvoje veřejná IP, lokalita a síť a vstupní bod Claude API). Otevře se příkazem `/metro`. Síťové dotazy dělá jen skript pro záložku SIGNAL (ipinfo.io); viz Privacy.

Unofficial fan-made theme, not affiliated with or endorsed by 4A Games or Deep Silver. "Metro Exodus" is their trademark.

## Install

At the prompt of a terminal session:

```
/plugin install mod-metro-menu --marketplace ActionExpress50/claude-metro-menu
```

From a shell:

```
claude plugin install mod-metro-menu --marketplace ActionExpress50/claude-metro-menu
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `ActionExpress50/claude-metro-menu`, then Add plugin.

Then start a new session and type `/metro`. To remove it: `claude plugin uninstall mod-metro-menu`.

**Cloud sessions** load plugins from the repository's own settings, not from your computer. To have the mod in a cloud session of a project, add this to that repository's `.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "mod-metro-menu": { "source": { "source": "github", "repo": "ActionExpress50/claude-metro-menu" } }
  },
  "enabledPlugins": { "mod-metro-menu@mod-metro-menu": true }
}
```

The SIGNAL tab's scan script needs PowerShell, so it stays empty where there is none (as in most cloud environments).

## Use

`/metro` opens the pane. At session start it also opens by itself when there is room: from 144 columns, or from 110 once you have opened it with `/metro` before.

| Tab | Key | Shows |
|---|---|---|
| AURORA | `1` | Model, git branch, working folder, prompts this session, last turn time and tool calls, **gas mask filter** (context window left; red at 20 % or less), **military-grade rounds** (session cost in USD, × 100 as MGR) |
| JOURNAL | `2` | Recent tool calls: ◌ running, ✓ succeeded, ✗ failed |
| INVENTORY | `3` | Files edited or written this session |
| RADIO | `4` | Rate limits as dosimeter bars, with reset times where Claude Code reports them |
| QUESTS | `5` | Up to 8 project folders with Claude Code sessions, most recent first; the current one is marked |
| QUICK LOAD | `6` | The last 3 other sessions, this folder's first. `7` / `8` / `9` load a session of this folder, or copy the `claude --resume` command for one elsewhere |
| SIGNAL | `0` | **Your exit** (public IP, location, network/ASN) and the **API edge** `api.anthropic.com` resolves to, with its network. `n` scans again. Where the model processes the session is shown as *not disclosed*: Anthropic does not tell the client, and the API edge is the front door (anycast), not that datacenter |

Buttons: `r` refresh (re-reads the last signal trace, no new scan), `c` **rest at camp** (compacts the conversation), `a` auto-rotation on/off. Tabs rotate every 30 seconds; a tab picked by hand stays at least 30 seconds. The quote at the bottom changes every 30 seconds.

## Signal trace

`scripts/metro-netscan.ps1` writes `data/metro-net.json`, which the SIGNAL tab reads. Run it before starting Claude Code if you like:

```
pwsh -NoProfile -File "$HOME\.claude\mods\claude-metro-menu\scripts\metro-netscan.ps1"
```

Otherwise the mod runs it at session start when the file is missing or older than 12 hours, and on `n` in the SIGNAL tab (`pwsh`, else Windows PowerShell). A trace older than 12 hours is marked stale.

## What it reads (privacy)

The mod's own code makes no network calls. The signal trace script does, at most once per 12 hours unless you press `n`:

- `https://ipinfo.io/json` (which sees your public IP) and `https://ipinfo.io/<edge ip>/json`, without a token or any other data.
- A DNS lookup of `api.anthropic.com`.

The result stays in `data/metro-net.json` in the mod folder.

- Session data from Claude Code: model, usage, cost, rate limits, tool calls of this session.
- `git rev-parse --abbrev-ref HEAD` in the working folder, for the branch name.
- The Claude Code transcripts folder (`~/.claude/projects`): for QUESTS and QUICK LOAD it lists the session files and reads the start and end of the most recent ones to find their working folder and title. It shows them only in the pane and keeps nothing after the session ends.

## Develop

From a copy of this folder:

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .          # a session with this copy loaded, without installing it
```

`hooks/register.tsx` is the whole mod; `types/index.d.ts` declares its session state. `.claude-plugin/types/` is written by Claude Code when it loads the mod (the API typings `tsconfig.json` extends) and is not part of the source.

## Changes

- **0.4.2**: tabs in one row at normal button height, wrapping to the next line when they do not fit; the divider lines are clipped instead of wrapping into a second line.
- **0.4.1**: tabs line up as fixed-width cards.

- **0.4.0**: SIGNAL tab (`0`): your network exit and the Claude API edge, from `scripts/metro-netscan.ps1`; the processing location is shown as not disclosed.

- **0.3.1**: README corrected: install from the organization library only (the local marketplace instructions did not apply to the library copy), auto-open widths, removal.
- **0.3.0**: first organization release; renamed from `metro-menu` to `mod-metro-menu` (the `mod-` prefix keeps mods together in the library); the test no longer depends on live rate limits.
