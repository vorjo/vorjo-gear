#!/usr/bin/env node
// create-vorjo-gear [folder] [--name ...] [--type private|unlisted|public] [--starter ...] [--yes]
// [--install]
//
// This does exactly what `vorjo-gear create` does. Once the package is on npm you can run:
//   npm create vorjo-gear@latest my-gear
import { main } from "./vorjo-gear.js";
main(["create", ...process.argv.slice(2)]);
