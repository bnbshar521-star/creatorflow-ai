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

test("checks srcset and poster references in addition to src and href", () => {
  const result = checkProjectFiles([
    {path:"index.html",content:'<html><body><img srcset="small.webp 480w, large.webp 1200w"><video poster="cover.webp"></video></body></html>'},
    {path:"small.webp",content:"image"}
  ]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/large.webp|cover.webp/);
});

test("flags unsafe HTML URLs and unsafe external-window links", () => {
  const result = checkProjectFiles([{
    path:"index.html",
    content:'<html><body><a href="javascript:alert(1)" target="_blank">Open</a></body></html>'
  }]);
  assert.equal(result.passed,false);
  assert.match(result.security_issues.join(" "),/Unsafe href URL/);
  assert.match(result.security_issues.join(" "),/noopener noreferrer/);
});

test("warns about duplicate HTML ids and missing linked page anchors", () => {
  const result = checkProjectFiles([
    {path:"index.html",content:'<html><body><a href="about.html#team">Team</a><div id="hero"></div><div id="hero"></div></body></html>'},
    {path:"about.html",content:'<html><body><section id="company"></section></body></html>'}
  ]);
  assert.equal(result.passed,true);
  assert.match(result.warnings.join(" "),/Duplicate HTML id/);
  assert.match(result.warnings.join(" "),/Anchor "#team" was not found/);
});

test("flags dynamic JavaScript execution patterns for review", () => {
  const result = checkProjectFiles([
    {path:"index.html",content:'<html><body><script src="app.js"></script></body></html>'},
    {path:"app.js",content:'const run = new Function("return 1");'}
  ]);
  assert.equal(result.passed,false);
  assert.match(result.security_issues.join(" "),/Dynamic code execution/);
});

test("rejects projects without a root index.html preview entry", () => {
  const result = checkProjectFiles([{path:"README.md",content:"Project notes"}]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/root index.html/);
});


test("checks every HTML page, not only the root entry", () => {
  const result = checkProjectFiles([
    {path:"index.html",content:"<html><body><a href='about.html'>About</a></body></html>"},
    {path:"about.html",content:"<html><body><img src='missing-team.png'></body></html>"}
  ]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/about.html.*missing-team.png/i);
});

test("resolves root preview references through a relative base href", () => {
  const result = checkProjectFiles([
    {path:"index.html",content:"<html><head><base href='site/'><link rel='stylesheet' href='styles.css'></head><body><script src='app.js'></script></body></html>"},
    {path:"site/index.html",content:"<html><body>Original</body></html>"},
    {path:"site/styles.css",content:"body{background:url('./hero.svg')}"},
    {path:"site/hero.svg",content:"<svg></svg>"},
    {path:"site/app.js",content:"document.body.dataset.ready='true'"}
  ]);
  assert.equal(result.passed,true);
});

test("checks local CSS imports and url assets", () => {
  const result = checkProjectFiles([
    {path:"index.html",content:"<html><head><link rel='stylesheet' href='styles.css'></head><body></body></html>"},
    {path:"styles.css",content:"@import 'theme.css'; .hero{background:url(images/hero.webp)}"}
  ]);
  assert.equal(result.passed,false);
  assert.match(result.errors.join(" "),/Missing local CSS assets/);
});
