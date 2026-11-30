# Call the Getriebe HTTP API

Start the [demo stack](../../README.md), then use Node.js 26.13.1 or later
to run this from the directory containing this README:

```sh
npm start
```

The example signs in as the demo requester, submits an order for 125.50,
signs in as the reviewer and completes the review. It prints
`Process completed with data` with `approved` set to `true`. The demo's
server already contains the Order approval model. The runner uses Node.js
built-in modules and talks to the same API as the browser.

Use `npm start -- tutorial linear` after deploying the linear document review
model in the Modeler. See the
[modeling tutorial](https://tokenjanitor.github.io/getriebe-docs/tutorials/model-a-process/)
for the BPMN files and further commands.
