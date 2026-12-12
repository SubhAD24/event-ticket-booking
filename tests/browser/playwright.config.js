import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: ["customer.spec.js", "staff.spec.js"],
  workers: 1,
  retries: 0,
  timeout: 45000,
  reporter: [["list"], ["html", { outputFolder: "../../docs/test-report/verified-tickets", open: "never" }]],
  use: {
    browserName: "chromium",
    baseURL: "http://127.0.0.1:5173",
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  },
});
