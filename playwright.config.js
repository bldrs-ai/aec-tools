import {defineConfig, devices} from '@playwright/test'

const port = 8090

export default defineConfig({
  testDir: 'apps',
  testMatch: '**/*.e2e.js',
  use: {baseURL: `http://localhost:${port}`},
  projects: [
    {name: 'desktop', use: {...devices['Desktop Chrome']}},
    {name: 'mobile', use: {...devices['Desktop Chrome'], viewport: {width: 390, height: 844}, hasTouch: true}},
  ],
  webServer: {
    command: `bun tools/build.mjs && PORT=${port} bun tools/serve.mjs`,
    url: `http://localhost:${port}/apps.json`,
    reuseExistingServer: !process.env.CI,
  },
})
