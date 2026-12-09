import { defineConfig } from 'vitest/config'

// Cross-platform way to opt in: `env` is set here, so no `NBS_LIVE=1 ...` shell syntax is needed.
export default defineConfig({
  test: {
    include: ['test/nbs.live.test.ts'],
    env: { NBS_LIVE: '1' },
    testTimeout: 30_000,
  },
})
