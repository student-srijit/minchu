// After `next build` with STATIC_EXPORT=1: make sure every per-page route-data file exists under the flat name
// the browser requests (`dashboard/__next.dashboard.__PAGE__.txt`). Some platforms export it nested
// (`dashboard/__next.dashboard/__PAGE__.txt`); without the flat copy the browser's prefetch gets a 404 and falls
// back to a full page load. Does nothing when there is no `out/` folder or the files are already flat.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve("out");
if (!fs.existsSync(root)) process.exit(0);

let copied = 0;

function flatten(parent, dirPath) {
  const stack = [dirPath];
  while (stack.length) {
    const dir = stack.pop();
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.name.endsWith(".txt")) {
        const flat = path.join(parent, path.relative(parent, full).split(path.sep).join("."));
        if (!fs.existsSync(flat)) {
          fs.copyFileSync(full, flat);
          copied++;
        }
      }
    }
  }
}

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = path.join(dir, e.name);
    if (e.name.startsWith("__next.")) flatten(dir, p);
    else walk(p);
  }
}

walk(root);
if (copied) console.log(`postbuild-export: added ${copied} flat route-data file(s)`);
