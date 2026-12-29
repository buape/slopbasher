#!/usr/bin/env node
process.argv.splice(2, 0, "lint")
import("../../dist/index.js")
