#!/usr/bin/env bash
# Stamp the app version: a short hash of index.html goes into <meta name="jt-build"> and into version.txt.
# Phones that keep the app open compare the two and show the "new version" banner when version.txt changes.
# Run it after every change to index.html, before committing (test19.js fails if you forget).
set -euo pipefail
cd "$(dirname "$0")/../../../.."
node -e '
const fs = require("fs");
const re = /<meta name="jt-build" content="[^"]*"/;
let html = fs.readFileSync("index.html", "utf8");
if (!re.test(html)) { console.error("index.html has no <meta name=\"jt-build\">"); process.exit(1); }
const norm = html.replace(re, "<meta name=\"jt-build\" content=\"\"");
const v = require("crypto").createHash("sha256").update(norm).digest("hex").slice(0, 12);
html = html.replace(re, `<meta name="jt-build" content="${v}"`);
fs.writeFileSync("index.html", html);
fs.writeFileSync("version.txt", v + "\n");
console.log("version " + v);
'
