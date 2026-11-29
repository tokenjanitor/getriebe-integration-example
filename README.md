# Getriebe integration example

Run the Order approval demo with the Effect server, Modeler and Getriebe Admin.
The example app embeds the published React worklist and owns the order and task forms.

## Run the released demo

Download `compose.yaml` from a release of this example and run
`docker compose up -d --wait` beside it. Open http://127.0.0.1:8080/.
Docker Compose pulls the pinned images. The release manifest identifies the
selected versions and the exact images tested together.

1. Download **Order BPMN** from the example app. Open **Modeler** and connect
   as `admin` with password `admin`. Import the BPMN and choose **Validate and deploy**.
2. Open the example app, sign in as `requester` with password `requester` and
   submit an order.
3. In a separate browser session, sign in to the example app as `reviewer`
   with password `reviewer`. Claim the task, open it and approve the order.
4. Refresh the requester's order status. Open **Getriebe Admin** as `admin`
   to inspect process problems.
5. Run `docker compose down` to stop the demo. Add `--volumes` to remove the
   demo database as well.

This stack uses built-in demonstration accounts and binds its HTTP endpoint
to loopback. SQLite is stored in the `workflow-data` volume and survives a
server restart. The server listens on loopback in the example container's
network namespace, so the browser uses one origin for apps and API.

## Build and verify

Use the Node.js and pnpm versions pinned here. Run
`pnpm install --frozen-lockfile`, `pnpm build` and
`pnpm exec playwright install chromium`.

Source `compose.yaml` takes complete image references in
`GETRIEBE_SERVER_IMAGE`, `GETRIEBE_MODELER_IMAGE`, `GETRIEBE_ADMIN_IMAGE`
and `GETRIEBE_EXAMPLE_IMAGE`. Set them, then run
`docker compose up -d --wait` and `pnpm test:integration` on a fresh demo
volume. The browser test deploys the model through Modeler, restarts the
server while the reviewer has a claim, then completes the order. Set
`GETRIEBE_EXAMPLE_URL` and `GETRIEBE_COMPOSE_FILE` to target a stack using
a different address or Compose file.

Each component publishes with its own version. To prepare a release of this
example, select exact GHCR version tags and a docs revision in the **Release
integration example** workflow. It resolves the digests, tests the resulting
Compose stack and attaches the verified Compose file and manifest to the
example release when publication is enabled.
