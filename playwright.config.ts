import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "./test",
	timeout: 90_000,
	workers: 1,
	use: { baseURL: process.env.GETRIEBE_EXAMPLE_URL ?? "http://127.0.0.1:8080" },
});
