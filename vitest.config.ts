import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // The live NBS validator test only runs through `npm run test:nbs`.
    exclude: ['test/nbs.live.test.ts', 'node_modules/**'],
  },
})
