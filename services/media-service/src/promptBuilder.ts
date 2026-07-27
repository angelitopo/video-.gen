import type { Product, ScenePlan } from "@adforge/shared-types";

const evasiveAiDetectionPatterns = [
  /\bundetectable\b/gi,
  /\bnot\s+ai(?:-|\s)?(?:looking|generated)?\b/gi,
  /\bavoid\s+ai\s+detection\b/gi,
  /\bbypass\s+ai\s+detection\b/gi
];

function sanitizePromptText(value: string): string {
  return evasiveAiDetectionPatterns
    .reduce((text, pattern) => text.replace(pattern, ""), value)
    .replace(/\s+/g, " ")
    .trim();
}

function optionalPromptPart(label: string, value?: string): string {
  const sanitized = value ? sanitizePromptText(value) : "";
  return sanitized ? ` ${label}: "${sanitized}".` : "";
}

export function buildVideoPrompt(plan: ScenePlan, product: Product): string {
  const header = [
    `${plan.totalDurationSec}-second vertical 9:16 short-form ad, handheld smartphone aesthetic,`,
    "natural imperfect lighting, casual real-world environment.",
    `On-screen character: ${sanitizePromptText(plan.persona.name)}, ${sanitizePromptText(plan.persona.vibe)}, in ${sanitizePromptText(plan.persona.setting)}.`,
    `Product: ${sanitizePromptText(product.title)}.`
  ].join(" ");

  const scenes = plan.scenes.map((scene) =>
    `Scene ${scene.sceneNumber} (${scene.durationSec}s, ${sanitizePromptText(scene.cameraFrame)}): ${sanitizePromptText(scene.action)}.` +
    optionalPromptPart("On-screen text", scene.onScreenText) +
    optionalPromptPart("Voiceover", scene.voiceoverLine) +
    (scene.notesForModel ? ` ${sanitizePromptText(scene.notesForModel)}` : "")
  ).join(" ");

  return [
    header,
    scenes,
    "Multi-shot feel with quick cuts between scenes.",
    "Include a visible AI-generated content disclosure label in the edit style: #AIGC."
  ].join(" ");
}
