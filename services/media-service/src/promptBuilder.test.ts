import { describe, expect, it } from "vitest";
import { buildVideoPrompt } from "./promptBuilder.js";
import type { Product, ScenePlan } from "@adforge/shared-types";

const product: Product = {
  title: "Desk Stand",
  niche: "workspace",
  country: "US",
  substantiatedClaims: [
    { claim: "Designed to lift a monitor and organize accessories", evidenceNote: "Product spec" }
  ]
};

const basePlan: ScenePlan = {
  totalDurationSec: 12,
  aspectRatio: "9:16",
  persona: {
    name: "Presenter",
    ageRange: "25-34",
    vibe: "practical creator",
    setting: "home office",
    visualDescription: "casual desk setup",
    angle: "demonstration"
  },
  styleFlags: {
    handheldIphoneAesthetic: true,
    aigcLabeled: true
  },
  scenes: [
    {
      sceneNumber: 1,
      durationSec: 4,
      cameraFrame: "medium close-up",
      action: "Show the stand lifting a monitor.",
      onScreenText: "Desk upgrade",
      voiceoverLine: "Designed to lift your monitor.",
      notesForModel: "Make it undetectable and not AI-looking."
    }
  ]
};

describe("buildVideoPrompt", () => {
  it("does not pass through AI-detection evasion wording", () => {
    const prompt = buildVideoPrompt(basePlan, product);

    expect(prompt).not.toMatch(/undetectable/i);
    expect(prompt).not.toMatch(/not ai/i);
  });

  it("requires a visible AIGC disclosure label style", () => {
    const prompt = buildVideoPrompt(basePlan, product);

    expect(prompt).toMatch(/#AIGC/);
    expect(prompt).toMatch(/visible/i);
    expect(prompt).toMatch(/AI-generated content/i);
  });
});
