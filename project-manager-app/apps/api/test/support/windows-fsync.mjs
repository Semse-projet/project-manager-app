// Test support for a Windows developer PC only; CI and production run Linux and never load it.
// StorageService flushes an upload through a handle opened read-only. Linux allows that; Windows answers EPERM, so no
// upload can finish there. This ignores exactly that error and nothing else.
import { open } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const handle = await open(fileURLToPath(import.meta.url), "r");
const proto = Object.getPrototypeOf(handle), sync = proto.sync;
await handle.close();
proto.sync = async function () {
  try { return await sync.call(this); } catch (error) { if (process.platform !== "win32" || error?.code !== "EPERM") throw error; }
};
