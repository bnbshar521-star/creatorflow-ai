import assert from "node:assert/strict";
import test from "node:test";
import { hasComfyUI, prepareComfyWorkflow } from "../functions/lib/comfyui-runtime.js";

test("ComfyUI is available only when endpoint and workflow are configured", () => {
  assert.equal(hasComfyUI({ COMFYUI_BASE_URL: "https://images.example", COMFYUI_WORKFLOW_JSON: "{}" }), true);
  assert.equal(hasComfyUI({ COMFYUI_BASE_URL: "https://images.example" }), false);
});

test("ComfyUI workflow replaces the prompt placeholder recursively", () => {
  const workflow = prepareComfyWorkflow(JSON.stringify({ "2": { class_type: "CLIPTextEncode", inputs: { text: "{{PROMPT}}" } } }), "a blue house");
  assert.equal(workflow["2"].inputs.text, "a blue house");
});

test("ComfyUI workflow rejects missing prompt placeholders", () => {
  assert.throws(() => prepareComfyWorkflow({ "2": { inputs: { text: "static" } } }, "prompt"), /placeholder/);
});