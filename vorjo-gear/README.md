# vorjo-gear

The Vorjo Gear SDK is now called [`@vorjo/gear-sdk`](https://www.npmjs.com/package/@vorjo/gear-sdk). For a new project, install that one:

```sh
npm install @vorjo/gear-sdk
```

This package keeps the earlier name working. It installs `@vorjo/gear-sdk` and passes everything on: `vorjo-gear`,
`vorjo-gear/node`, `/express`, `/fetch`, `/browser`, `/testing` and the `vorjo-gear` command.

To move a Gear to the new name:

1. `npm uninstall vorjo-gear && npm install @vorjo/gear-sdk`
2. In your code, change `"vorjo-gear"` to `"@vorjo/gear-sdk"`, and `"vorjo-gear/node"` to `"@vorjo/gear-sdk/node"`.

The functions and the `vorjo-gear` command are the same. Docs: https://vorjo.com/developers/gear-sdk
