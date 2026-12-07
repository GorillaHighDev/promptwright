#!/usr/bin/env node
import { main } from '../src/cli.js';

main().catch((err) => {
  console.error(`promptwright: ${err.message}`);
  process.exit(1);
});
