#!/usr/bin/env node
// Compatibility for existing Railway start overrides. Startup must never baseline,
// reopen migration history, delete duplicates or run db push implicitly.
import "./verify-release-schema.mjs";
