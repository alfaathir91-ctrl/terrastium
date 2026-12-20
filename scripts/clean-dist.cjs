// Remove previous build output so stale chunks never ship with a new deploy.
const fs = require("fs");
const path = require("path");

const dist = path.join(__dirname, "..", "dist");
for (const entry of ["index.js", "chunks", "assets"]) {
  fs.rmSync(path.join(dist, entry), { recursive: true, force: true });
}
