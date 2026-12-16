// Stamp dist/index.html with content hashes so browsers always load the
// current bundle after a deploy (assets stay cacheable, the URL changes).
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const dist = path.join(__dirname, "..", "dist");
const htmlPath = path.join(dist, "index.html");
const short = (file) =>
  crypto
    .createHash("sha256")
    .update(fs.readFileSync(path.join(dist, file)))
    .digest("hex")
    .slice(0, 10);

const js = short("index.js");
const css = short("index.css");
let html = fs.readFileSync(htmlPath, "utf8");
html = html
  .replace(/\/index\.js(\?v=[a-f0-9]+)?/g, `/index.js?v=${js}`)
  .replace(/\/index\.css(\?v=[a-f0-9]+)?/g, `/index.css?v=${css}`);
fs.writeFileSync(htmlPath, html);
console.log(`stamped index.js?v=${js} index.css?v=${css}`);
