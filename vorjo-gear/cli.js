#!/usr/bin/env node
// The command line of @vorjo/gear-sdk, under the package's earlier name.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "@vorjo/gear-sdk/cli";
export * from "@vorjo/gear-sdk/cli";
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
