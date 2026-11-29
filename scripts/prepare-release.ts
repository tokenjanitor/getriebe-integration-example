import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import manifest from "../package.json" with { type: "json" };

const [
	release,
	server,
	modeler,
	admin,
	example,
	docsRevision,
	output,
	...extra
] = process.argv.slice(2);
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const taggedImage =
	/^ghcr\.io\/[a-z0-9._-]+\/[a-z0-9._-]+:(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
if (
	!release ||
	!semver.test(release) ||
	!docsRevision ||
	!/^[a-f0-9]{40}$/.test(docsRevision) ||
	!output ||
	extra.length ||
	!server ||
	!modeler ||
	!admin ||
	!example ||
	![server, modeler, admin, example].every((image) => taggedImage.test(image))
) {
	throw new Error(
		"Usage: pnpm prepare:release VERSION SERVER_IMAGE MODELER_IMAGE ADMIN_IMAGE EXAMPLE_IMAGE DOCS_COMMIT OUTPUT_DIRECTORY",
	);
}

const selected = { server, modeler, admin, example };
const exampleRevision = execFileSync("git", ["rev-parse", "HEAD"], {
	encoding: "utf8",
}).trim();
const destination = resolve(output);
mkdirSync(destination, { recursive: true });
const env = {
	...process.env,
	GETRIEBE_SERVER_IMAGE: server,
	GETRIEBE_MODELER_IMAGE: modeler,
	GETRIEBE_ADMIN_IMAGE: admin,
	GETRIEBE_EXAMPLE_IMAGE: example,
};
const composeFile = join(destination, "compose.yaml");
const compose = execFileSync(
	"docker",
	[
		"compose",
		"-p",
		"getriebe-integration",
		"config",
		"--no-path-resolution",
		"--resolve-image-digests",
	],
	{
		env,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
	},
);
writeFileSync(composeFile, compose);
const resolved = JSON.parse(
	execFileSync(
		"docker",
		["compose", "-f", composeFile, "config", "--format", "json"],
		{ encoding: "utf8" },
	),
) as {
	services: Record<string, { image?: string }>;
};
const artifacts = Object.entries(selected).map(([service, image]) => {
	const reference = resolved.services[service]?.image;
	const digest = reference?.match(/@(sha256:[0-9a-f]{64})$/)?.[1];
	if (!digest)
		throw new Error("Compose did not pin " + service + " to an image digest.");
	return { service, image, reference, digest };
});

const npmVersion = manifest.dependencies["@getriebe/http-client"];
if (
	!semver.test(npmVersion) ||
	npmVersion !== manifest.dependencies["@getriebe/worklist"]
) {
	throw new Error(
		"The example must pin the same release of both Getriebe packages.",
	);
}
writeFileSync(
	join(destination, "release-manifest.json"),
	JSON.stringify(
		{
			release,
			artifacts,
			npmVersion,
			docsRevision,
			exampleRevision,
		},
		null,
		2,
	) + "\n",
);
