import { readFileSync } from "node:fs";

const source = readFileSync("creatorflow-tools.js", "utf8");
const index = readFileSync("index.html", "utf8");
if (!index.includes('<script src="creatorflow-tools.js?v=3"></script>')) throw new Error("index.html must load the cache-busted Studio asset.");
const match = source.match(/d\.innerHTML='([\s\S]*?)';\ndocument\.body/);
if (!match) throw new Error("Could not locate Studio dialog markup.");
const html = match[1];
const opens = (html.match(/<section\b/g) || []).length;
const closes = (html.match(/<\/section>/g) || []).length;
if (opens !== closes) throw new Error("Unbalanced Studio sections: " + opens + " opening, " + closes + " closing.");

const panes = [...html.matchAll(/data-pane="([^"]+)"/g)].map(x => x[1]);
for (const pane of ["image", "aiimage", "video", "prompt", "brand"]) {
  if (panes.filter(x => x === pane).length !== 1) throw new Error("Expected exactly one " + pane + " pane.");
}
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(x => x[1]);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
if (duplicates.length) throw new Error("Duplicate Studio element IDs: " + [...new Set(duplicates)].join(", "));
for (const id of ["cfImgFile","cfImgGo","cfAIImgPrompt","cfAIImgGenerate","cfAIImgDownload","cfVidFile","cfVidPlay","cfVidExport","cfMotionFile","cfMotionCreate","cfPBuild","cfPCopy","cfBrandSave","cfBrandExport"]) {
  if (!ids.includes(id)) throw new Error("Missing required Studio control: " + id);
}
for (const id of ["cfBrandSave","cfBrandExport","cfVidPlay","cfVidExport","cfImgGo","cfAIImgGenerate","cfMotionCreate","cfPBuild"]) {
  if (!source.includes('$("' + id + '")')) throw new Error("Missing handler reference for " + id);
}
if (!source.includes("requestedW>0&&!(requestedH>0)") || !source.includes("requestedH>0&&!(requestedW>0)")) throw new Error("Image resize must preserve aspect ratio when only one dimension is supplied.");
if (!source.includes("w*h>40000000")) throw new Error("Image resize must guard against oversized canvas allocations.");
if (!source.includes("MediaRecorder") || !source.includes("video/webm")) throw new Error("Video Lab must implement browser-based WebM export.");
if (!source.includes("@cf/black-forest-labs/flux-1-schnell") && !source.includes("/api/generate-image")) throw new Error("AI Image Studio must call the authenticated image-generation endpoint.");
if (!source.includes("creatorFlowGetAccessToken")) throw new Error("AI Image Studio must send an authenticated session token.");
if (!source.includes("cfMotionRatio") || !source.includes("captureStream(30)")) throw new Error("Motion video creator must render a local canvas stream.");
if (!html.includes("Export selected range (WebM)")) throw new Error("Video Lab must expose its WebM export control.");
if (!source.includes("max-height:calc(90dvh - 125px)")) throw new Error("Studio body must remain scrollable within the mobile viewport.");
if (!source.includes('classList.remove("sidebar-open")')) throw new Error("Opening Studio must close the mobile navigation drawer.");
console.log("CreatorFlow Studio structure checks passed.");
