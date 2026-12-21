#!/bin/sh
# Run the UI QA agent's own specs inside the image: the unit specs, then the
# opt-in end-to-end specs that launch a real browser over the fixture.
set -eu

cd /src/dsh
vitest=apps/web/node_modules/vitest/vitest.mjs

node "$vitest" run packages/experimental/ui-qa/tests --reporter=dot
UIQA_E2E=1 node "$vitest" run packages/experimental/ui-qa/tests/e2e.spec.ts --reporter=dot
