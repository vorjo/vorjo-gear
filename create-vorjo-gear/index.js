#!/usr/bin/env node
// Start a new Gear with one command:
//   npm create vorjo-gear@latest my-gear -- --name "My Gear" --type private --yes
import { main } from "@vorjo/gear-sdk/cli";
main(["create", ...process.argv.slice(2)]);
