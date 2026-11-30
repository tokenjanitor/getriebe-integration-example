# Getriebe integration example

Run the Order approval demo with the Effect server, Modeler and Getriebe Admin.
The example app embeds the published React worklist and owns the order and task forms.

## Browser quickstart

Use Docker with the Compose plugin. Clone this repository or download its
source ZIP. In the repository directory, run:

```sh
docker compose up -d --wait
```

Compose pulls the `latest` images for the server, Modeler, Admin, and demo app.
Versioned demo releases record tested image digests for repeatable runs.

Open <http://127.0.0.1:8080/>. The server loads the Order approval model at
startup.

1. Sign in as `requester` with password `requester`, enter an amount of
   `125.50` and select **Submit order**.
2. In a private window or separate browser profile, sign in as `reviewer` with
   password `reviewer`. Claim the review, open it and select **Approve order**.
3. In the requester window, select **Refresh order status** and look for
   **Order approved**.

When you are ready to explore the model, open **Modeler**, connect as
`admin` with password `admin`, and import **Order BPMN** from the app.
Select **Validate and deploy** to create a runnable version. **Getriebe
Admin** can be opened with the same admin account. Choose **Problems** to
inspect process problems.

Run `docker compose down` to stop the demo. Add `--volumes` to remove the
demo database as well. The [HTTP example](examples/http/) runs the same
approval against the demo API from a terminal.

This stack uses built-in demonstration accounts and binds its HTTP endpoint
to loopback. SQLite is stored in the `workflow-data` volume and survives a
server restart. The server listens on loopback in the example container's
network namespace, so the browser uses one origin for apps and API.

## Build and verify

Use the Node.js and pnpm versions pinned here. Run
`pnpm install --frozen-lockfile`, `pnpm build` and
`pnpm exec playwright install chromium`.

To test other builds, override the image references in
`GETRIEBE_SERVER_IMAGE`, `GETRIEBE_MODELER_IMAGE`, `GETRIEBE_ADMIN_IMAGE`
and `GETRIEBE_EXAMPLE_IMAGE`. Set them, then run
`docker compose up -d --wait` and `pnpm test:integration` on a fresh demo
volume. The browser tests approve a preloaded order across a server restart and
separately deploy the BPMN through Modeler. Set
`GETRIEBE_EXAMPLE_URL` and `GETRIEBE_COMPOSE_FILE` to target a stack using
a different address or Compose file.

Each component publishes with its own version. To prepare a release of this
example, select exact GHCR version tags and a docs revision in the **Release
integration example** workflow. It resolves the digests, tests the resulting
Compose stack and attaches the verified Compose file and manifest to the
example release when publication is enabled.
