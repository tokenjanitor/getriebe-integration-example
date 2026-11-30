# Embed the TypeScript engine

This example runs a workflow without a server. It saves and restores the
instance at a User Task, completes the task, and checks that the instance
reaches the `registered` end.

Use Node.js 26.13.1 or later. From the directory containing this README,
install the locked dependencies from the public npm registry and run the
example:

```sh
npm ci
npm start
```

Expect `Waiting for review` and `Reached registered`.
