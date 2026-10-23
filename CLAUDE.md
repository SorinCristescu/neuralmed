@AGENTS.md

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`SorinCristescu/neuralmed`), via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Definition of done

A ticket is done only when its migration (if any) is applied on production and on the demo, the demo is redeployed from `main`, and the feature is checked on demo.neuralmed.io. See `docs/agents/definition-of-done.md`.
