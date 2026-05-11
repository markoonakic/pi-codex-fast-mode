# pi-codex-fast-mode

Minimal Pi extension for OpenAI Codex “fast mode”. It only toggles `service_tier: "priority"` on configured `openai-codex` Responses models.

## Why local?

I found several public packages that implement similar behavior:

- `@benvargas/pi-openai-fast` — small and clean, but defaults only to GPT-5.4.
- `pi-codex-fast` — more complete and uses provider wrappers for native `serviceTier` options, but includes footer/status styling and more moving parts.
- `pi-service-tier` — broad service-tier UI for multiple providers; more than needed here.
- Other packages mix in verbosity changes, Anthropic handling, or UI/status features.

This package keeps only the desired Codex behavior and avoids footer, usage, image, and settings UI changes.

## Usage

Install from GitHub:

```bash
pi install git:github.com/markoonakic/pi-codex-fast-mode
```

Try once without installing:

```bash
pi -e git:github.com/markoonakic/pi-codex-fast-mode --fast
```

Test from a local checkout:

```bash
pi -e /Users/marko/Projects/pi-codex-fast-mode --fast
```

Commands:

```text
/fast          Toggle on/off
/fast on       Enable and persist, if persistState is true
/fast off      Disable and persist, if persistState is true
/fast status   Show current state
```

Flag:

```text
--fast         Enable for this session only
```

## Config

The extension reads config using project-over-global precedence:

1. `<cwd>/.pi/extensions/pi-codex-fast-mode.json`
2. `~/.pi/agent/extensions/pi-codex-fast-mode.json` (or `PI_CODING_AGENT_DIR/extensions/...`)

Default config:

```json
{
  "enabled": false,
  "persistState": true,
  "models": [
    "openai-codex/gpt-5.4",
    "openai-codex/gpt-5.5"
  ]
}
```

Model entries can be provider-qualified (`openai-codex/gpt-5.5`) or bare (`gpt-5.5`). Only the `openai-codex` provider is eligible.

## Notes

- The implementation uses Pi’s `before_provider_request` hook and injects `service_tier: "priority"` into the final provider payload.
- Because this is payload-level injection, Pi usage/cost displays may not account for any priority-tier pricing multiplier unless Pi later exposes this as first-class request metadata.
- The extension does not change model, tools, thinking level, prompts, verbosity, footer, or image generation.
