import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const fixture = fileURLToPath(
	new URL("../public/order-approval.bpmn", import.meta.url),
);

async function signIn(page: Page, username: string, button = "Sign in") {
	await page.getByLabel("Username").fill(username);
	await page.getByLabel("Password").fill(username);
	await page.getByRole("button", { name: button, exact: true }).click();
}

test("approves a preloaded order across a server restart", async ({
	baseURL,
	browser,
	page,
}) => {
	const requester = await browser.newPage(baseURL ? { baseURL } : {});
	const reviewer = await browser.newPage(baseURL ? { baseURL } : {});
	try {
		await requester.goto("/");
		await signIn(requester, "requester");
		await requester.getByLabel("Amount").fill("125.50");
		await requester.getByRole("button", { name: "Submit order" }).click();
		await expect(requester.getByText("Order awaiting action")).toBeVisible();

		await reviewer.goto("/");
		await signIn(reviewer, "reviewer");
		const task = reviewer
			.getByRole("listitem")
			.filter({ hasText: "reviewOrder" });
		await expect(task).toHaveCount(1);
		await task.getByRole("button", { name: "Claim", exact: true }).click();
		await expect(
			task.getByRole("button", { name: "Release", exact: true }),
		).toBeVisible();

		const composeFile = process.env.GETRIEBE_COMPOSE_FILE ?? "compose.yaml";
		execFileSync(
			"docker",
			["compose", "-f", composeFile, "restart", "server"],
			{
				stdio: "inherit",
				timeout: 30_000,
			},
		);
		await expect
			.poll(async () => (await page.request.get("/api/v1/health/ready")).ok())
			.toBe(true);
		await reviewer.reload();
		await signIn(reviewer, "reviewer");
		await expect(
			task.getByRole("button", { name: "Release", exact: true }),
		).toBeVisible();
		await task.getByRole("button", { name: "Open", exact: true }).click();
		await expect(
			reviewer.getByRole("heading", { name: "Review order", exact: true }),
		).toBeVisible();
		await reviewer
			.getByRole("button", { name: "Approve order", exact: true })
			.click();
		await expect(reviewer.getByText("Decision recorded.")).toBeVisible();
		await expect(task).toHaveCount(0);

		await requester.reload();
		await signIn(requester, "requester");
		await requester
			.getByRole("button", { name: "Refresh order status" })
			.click();
		await expect(
			requester.getByText("Order approved", { exact: true }),
		).toBeVisible();

		await page.goto("/backoffice/");
		const signInButton = page.getByRole("button", { name: "Sign in", exact: true });
		const dashboard = page.getByRole("heading", { name: "Operations dashboard" });
		await expect(signInButton.or(dashboard)).toBeVisible();
		if (await signInButton.isVisible()) {
			await signIn(page, "admin");
		}
		await expect(dashboard).toBeVisible();
		await page
			.getByRole("navigation", { name: "Administration" })
			.getByRole("link", { name: "Problems", exact: true })
			.click();
		await expect(page.getByRole("heading", { name: "Process problems" })).toBeVisible();
	} finally {
		await Promise.all([requester.close(), reviewer.close()]);
	}
});

test("deploys the order model through the Modeler", async ({ page }) => {
	await page.goto("/modeler/");
	await signIn(page, "admin", "Connect");
	await expect(page.getByText(/^Live profile from/)).toBeVisible();
	await page.locator("input[type=file]").setInputFiles(fixture);
	await expect(page.locator(".document")).toHaveText("order-approval");
	const deploymentReply = page.waitForResponse(
		(response) =>
			response.url().endsWith("/api/v1/deployments") &&
			response.request().method() === "POST",
	);
	await page.getByRole("button", { name: "Validate and deploy" }).click();
	expect((await deploymentReply).status()).toBe(201);
});
