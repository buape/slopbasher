#!/usr/bin/env node
process.argv.splice(2, 0, "format")
import("../../dist/index.js")
