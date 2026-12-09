import test from "node:test";
import assert from "node:assert/strict";
import { checkProjectFiles } from "../functions/lib/project-check.js";

test("accepts a coherent static website", () => {
  const result = checkProjectFiles([
    {path:"index.html",content:'<html><head><link href="style.css"></head><body><script src="app.js"></script></body></html>'},
    {path:"style.css",content:"body{font-family:sans-serif}"},
    {path:"app.js",content:"document.body.dataset.ready='true';"}
  ]);
  assert.equal(result.passed,true);
  assert.deepEqual(result.warnings,[]);
  assert.equal(result.entry_file,"index.html");
});

test("rejects missing local assets so the direct preview is not broken", () => {
  const result = checkProjectFiles([{path:"index.html",content:'<html><body><img src="missing.png"></body></html>'}]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/Missing local HTML assets/);
});

test("rejects unsafe paths, duplicate paths, and invalid package JSON", () => {
  const result = checkProjectFiles([
    {path:"../secret.txt",content:"x"},
    {path:"index.html",content:"<html><body></body></html>"},
    {path:"index.html",content:"duplicate"},
    {path:"package.json",content:"{bad json"}
  ]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/Unsafe|Duplicate|invalid JSON/i);
});

test("rejects module scripts that the direct preview cannot execute", () => {
  const result = checkProjectFiles([{path:"index.html",content:'<html><body><script type="module" src="/src/main.js"></script></body></html>'}]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/ES module scripts/);
});

test("rejects projects without a root index.html preview entry", () => {
  const result = checkProjectFiles([{path:"README.md",content:"Project notes"}]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/root index.html/);
});
