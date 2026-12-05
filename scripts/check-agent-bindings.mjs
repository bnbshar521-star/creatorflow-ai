import { readFileSync } from "node:fs";

const pagesConfig = readFileSync("wrangler.toml", "utf8");
const workerConfig = readFileSync("agent-orchestrator/wrangler.toml", "utf8");
const workerSource = readFileSync("agent-orchestrator/index.js", "utf8");

const required = [
  ["MESSAGE_ANALYZER", "MessageAnalysisAgent"],
  ["INTENT_ANALYZER", "IntentUnderstandingAgent"],
  ["RESEARCH_ANALYST", "ResearchAnalystAgent"],
  ["FACT_CHECKER", "FactCheckerAgent"],
  ["QUALITY_CONTROLLER", "QualityControllerAgent"],
  ["BUILDER_ARCHITECT", "BuilderArchitectAgent"],
  ["BUILDER_QUALITY", "BuilderQualityAgent"],
  ["DEVELOPER_AGENT", "DeveloperAgent"],
  ["WEBSITE_BUILDER", "WebsiteBuilderAgent"],
  ["APP_BUILDER", "AppBuilderAgent"],
  ["DATA_ANALYST", "DataAnalysisAgent"],
  ["DESIGN_AGENT", "DesignAgent"],
  ["AUDIO_SPEECH_AGENT", "AudioSpeechAgent"],
  ["VIDEO_AGENT", "VideoAgent"],
  ["MARKETING_AGENT", "MarketingAgent"],
  ["FILE_ANALYZER", "FileAnalysisAgent"],
  ["TASK_PLANNER", "TaskPlanningAgent"],
  ["IMAGE_PROMPT_AGENT", "ImagePromptAgent"],
  ["CHARACTER_AGENT", "CharacterContinuityAgent"],
  ["TASK_EXECUTOR", "TaskExecutionAgent"],
  ["BUILD_TASKS", "BuilderTaskAgent"]
];
for (const [binding, className] of required) {
  const bindingBlock = new RegExp('name\\s*=\\s*"' + binding + '"[\\s\\S]{0,120}?class_name\\s*=\\s*"' + className + '"[\\s\\S]{0,100}?script_name\\s*=\\s*"creatorflow-agent-orchestrator"');
  if (!bindingBlock.test(pagesConfig)) throw new Error('Pages is missing Durable Object binding ' + binding + ' -> ' + className);
  const workerBinding = new RegExp('name\\s*=\\s*"' + binding + '"[\\s\\S]{0,100}?class_name\\s*=\\s*"' + className + '"');
  if (!workerBinding.test(workerConfig)) throw new Error('Orchestrator Worker is missing binding ' + binding);
  if (!workerSource.includes('export class ' + className)) throw new Error('Orchestrator Worker does not export ' + className);
}
console.log("All required Durable Object agents are exported and bound to Pages.");
