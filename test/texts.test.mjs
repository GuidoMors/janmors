// Every text in the code must have a Dutch version in src/nl.ts.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (dir) =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true })
    .filter((f) => /\.tsx?$/.test(f) && f !== "nl.ts")
    .map((f) => [f, readFileSync(new URL(`../${dir}/${f}`, import.meta.url), "utf8")]);
const nl = new Set(
  [...readFileSync(new URL("../src/nl.ts", import.meta.url), "utf8").matchAll(/^ {2}(?:"((?:[^"\\]|\\.)*)"|(\w+)):\s/gm)].map((m) => m[1] ?? m[2]),
);
const PLACES = [
  /\bt\(\s*"([^"]*)"/g,
  /\bsay\(\s*"([^"]*)"/g,
  /\bnew (?:Error\(|ApiError\([^,]+,|Problem\(\d+,) ?"([^"]*)"/g,
  /\bt\([^()]*? \? "([^"]*)" : "([^"]*)"/g,
  /text\([^;]*, "([A-Z][^"]*\.)"\)/g,
  /\b(?:name|ground): "([A-Z][^"]*)"/g,
];

test("no Dutch text is missing", () => {
  const missing = new Set();
  let n = 0;
  for (const [file, code] of [...read("src"), ...read("server")])
    for (const place of PLACES)
      for (const m of code.matchAll(place))
        for (const s of m.slice(1))
          if (s && /^[A-Z“{].*[a-z]/.test(s)) {
            n++;
            if (!nl.has(s)) missing.add(`${file}: ${s}`);
          }
  // lists of names that are translated later
  for (const [file, list] of [
    ["src/admin/roomNames.ts", /NAMES[^{]*\{([\s\S]*?)\n\}/],
    ["src/loodsloper/Loodsloper.tsx", /HINTS[^{]*\{([\s\S]*?)\n\}/],
    ["src/admin/Galleries.tsx", /GROUNDS[^=]*= \{([\s\S]*?)\};/],
    ["src/studio/Canvas.tsx", /this\.B = \[([\s\S]*?)\]/],
  ]) {
    const found = [
      ...readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
        .match(list)[1]
        .matchAll(file.includes("Canvas") ? /"([^"]+)"/g : /: "([^"]+)"/g),
    ];
    assert.ok(found.length > 5, file);
    for (const [, s] of found) if (!s.startsWith("#") && !nl.has(s)) missing.add(`${file}: ${s}`);
  }
  assert.ok(n > 200, `found only ${n} texts`);
  assert.deepEqual([...missing], []);
});
