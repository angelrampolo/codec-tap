import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: './tests/browser', timeout: 60000, workers: 1, use: { baseURL: 'http://127.0.0.1:3187', headless: true, launchOptions: { executablePath: process.env.CHROME_PATH || '/opt/google/chrome/chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] }, screenshot: 'only-on-failure', trace: 'retain-on-failure' }, webServer: [
  { command: 'node tests/serve.mjs draft 3187', url: 'http://127.0.0.1:3187/api/health', timeout: 60000, reuseExistingServer: false, stdout: 'pipe', stderr: 'pipe' },
  { command: 'node tests/serve.mjs active 3188', url: 'http://127.0.0.1:3188/api/health', timeout: 60000, reuseExistingServer: false, stdout: 'pipe', stderr: 'pipe' }
] });
