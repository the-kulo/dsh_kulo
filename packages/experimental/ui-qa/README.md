# UI QA agent

A prototype agent that tests a product the way a person notices problems: it
drives a real browser through an exploration script, observes each screen, and
reports visual, consistency, and interaction findings a reviewer can triage.

It complements unit, contract, and smoke tests. Those layers check what the
author intended; this layer asks what a first-time user actually experiences.

## What it does

1. Runs a scenario in headless Chrome at a chosen viewport.
2. At each `snapshot` step, captures a screenshot and a computed-style and
   layout snapshot of the page.
3. Applies deterministic rules that encode human-factors checks (contrast,
   target size, focus visibility, placeholder-only labels, overflow and controls
   clipped out of reach, font and control consistency, spacing rhythm, heading
   order).
4. Optionally sends each screenshot to a multimodal model that judges it against
   the same rubric a person would use.
5. Deduplicates across steps and writes `report.json` plus `report.md`.

## Quick start

```sh
# A landing-page pass over a local file or a URL
node --import tsx/esm packages/experimental/ui-qa/src/cli.ts \
  --url ./packages/experimental/ui-qa/fixtures/defective.html

# A scripted persona run
node --import tsx/esm packages/experimental/ui-qa/src/cli.ts \
  --url ./packages/experimental/ui-qa/fixtures/defective.html \
  --scenario ./packages/experimental/ui-qa/examples/defective-scenario.json \
  --viewport 390x844 --out ./ui-qa-report
```

The fixture is a deliberately flawed page. A run over it reports low-contrast
text, three competing primary buttons, a placeholder-only input, a suppressed
focus outline, a broken image, horizontal overflow, mixed font families, skipped
heading levels, off-grid padding, and targets below the 44px touch minimum (24px
on a wide viewport).

## Scenario format

```jsonc
{
  "name": "Trial signup first visit",
  "persona": { "role": "first-time visitor", "goal": "complete the signup form" },
  "steps": [
    { "action": "navigate", "url": "https://example.com/start" },
    { "action": "click", "selector": "#email" },
    { "action": "type", "selector": "#email", "text": "priya@example.com" },
    { "action": "wait", "ms": 400 },
    { "action": "scroll", "direction": "down" },
    { "action": "snapshot", "label": "form-filled" }
  ]
}
```

Actions: `navigate`, `click`, `type`, `wait`, `scroll` (`down` | `up` |
`bottom`), `snapshot`. Only `snapshot` steps produce findings; a run without one
observes the final state. The persona is passed to the vision judge and is
otherwise documentation for the report reader.

## Rubric

| Category | Question a person asks |
|---|---|
| `visual-hierarchy` | Can I tell what matters most and what to do next? |
| `consistency` | Do similar things look and behave the same everywhere? |
| `spacing` | Does everything line up on a shared rhythm? |
| `typography` | Is the text comfortable to read at a glance? |
| `color-contrast` | Can I read this in bright light or with weak eyes? |
| `interaction` | Does it respond the way I expect from every other app? |
| `forms` | Do I know what to type, and will I be told what went wrong? |
| `responsive` | Does it still work when the window changes? |
| `media` | Do pictures load, and does the layout survive a failure? |
| `content` | Are the words and structure understandable? |

Every finding carries a rule id, category, severity (`blocker`, `major`,
`minor`, `nit`), element descriptor, source (`analyzer` or `judge`), and the
step and screenshot that prove it.

## Vision judge

Deterministic rules cannot judge whether a screen *feels* cluttered or
untrustworthy. Pass `--judge` and configure an OpenAI-compatible endpoint:

```sh
UIQA_LLM_BASE_URL=https://api.moonshot.cn/v1 \
UIQA_LLM_API_KEY=... \
UIQA_LLM_MODEL=... \
node --import tsx/esm packages/experimental/ui-qa/src/cli.ts --url <url> --judge
```

The judge receives the persona, a compact control inventory, and the
screenshot, and returns a JSON array parsed and validated by `parseFindings`.
Invalid entries are dropped rather than guessed at.

## Tests

```sh
# Unit specs
node apps/web/node_modules/vitest/vitest.mjs run packages/experimental/ui-qa/tests

# Opt-in specs that launch a real browser
UIQA_E2E=1 node apps/web/node_modules/vitest/vitest.mjs run packages/experimental/ui-qa/tests/e2e.spec.ts
```

To run the agent and the dsh Web GUI inside a container image instead, see
[container/README.md](container/README.md).

## Model Experience

By default the package is invisible to a Session: it adds no prompt sections,
tools, events, or persisted state, and it is mounted in no shipped profile.

With `--judge`, each snapshot step makes exactly one chat completion: a fixed
system policy, one user message containing the persona, a bounded control
inventory (at most 40 controls and 20 headings), and one PNG screenshot sent as
a data URL. Requests use temperature 0 and no tools. Nothing enters a Session
log, so the review is not reconstructable from session history and must be
re-derived by rerunning the scenario. Image payloads are bounded only by the
viewport size; a very large viewport raises the per-request image bytes.

## Known Limitations and Deferred Work

- **Exploration is scripted, not autonomous.** Scenarios are authored or
  supplied by a caller; nothing proposes the next action. An LLM planner that
  reads a snapshot, chooses an action, and stops at coverage limits is the next
  step and is not implemented.
- **Rules are heuristics tuned for low noise, not measurements of taste.**
  Contrast follows WCAG AA thresholds; font-count, spacing-rhythm, and
  primary-action rules are approximations. Margins are excluded from the
  rhythm rule because user-agent defaults dominate them.
- **A split button counts as two primary actions.** The primary-action rule
  compares rendered buttons, so a main action with an attached menu anchor reads
  as two competing primaries.
- **The vision judge is uncalibrated.** No labeled set compares its findings
  with human reviewers yet, so precision and recall are unknown. Treat its
  output as leads, not verdicts.
- **No cross-step state.** Every snapshot is stateless; cookies,
  `localStorage`, service workers, and login sessions are out of scope.
- **Viewport screenshots only.** Full-page capture, element-level clips, and
  animation or transition states are not recorded.
- **One browser family.** The driver speaks CDP to a Chromium executable found
  on the host; Firefox and WebKit are unsupported.
- **Desktop applications are out of scope.** The package targets web pages;
  driving native windows needs the computer-use seam instead.
- **Not integrated into a profile or CI.** There is no `cordis.patch.yml`, so
  no shipped composition enables it. The CLI is the only entry point.
