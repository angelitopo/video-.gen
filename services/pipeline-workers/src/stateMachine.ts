export const campaignTransitions = [
  { from: "draft", on: "start", enqueue: "ingest.transcribe", to: "ingesting" },
  { from: "ingesting", on: "transcripts.completed", enqueue: "llm.patterns", to: "patterning" },
  { from: "patterning", on: "style_profile.stored", enqueue: "llm.agent_review", to: "reviewing" },
  { from: "reviewing", on: "agent_reviews.collapsed", enqueue: "llm.scripts+llm.personas", to: "scripting/casting" },
  { from: "scripting/casting", on: "script_and_personas.ready", enqueue: "media.image", to: "imaging" },
  { from: "imaging", on: "actor_stills.stored", enqueue: "llm.scenes", to: "scening" },
  { from: "scening", on: "scene_plans.stored", enqueue: "media.video", to: "generating" },
  { from: "generating", on: "media.completed", enqueue: "render.final", to: "rendering" },
  { from: "rendering", on: "final_assets.stored", enqueue: null, to: "review" },
  { from: "review", on: "human.approved", enqueue: "publish.schedule", to: "publishing" },
  { from: "publishing", on: "postbridge.confirmed", enqueue: null, to: "complete" }
] as const;

export function nextTransition(status: string, event: string) {
  return campaignTransitions.find((transition) => transition.from === status && transition.on === event);
}

export type MockCampaignInput = {
  campaignId: string;
  product: {
    title: string;
    niche: string;
    substantiatedClaims: Array<{ claim: string; evidenceNote: string }>;
  };
  corpus: Array<{ creatorRef: string; text: string }>;
};

export type MockCampaignResult = {
  status: "review" | "failed";
  steps: string[];
  script: {
    hook: string;
    body: string[];
    cta: string;
    claimsUsed: string[];
    lintStatus: "passed" | "rejected";
    approved: boolean;
  };
  asset: {
    kind: "final_video";
    objectKey: string;
    aigcLabel: true;
  };
};

export function validateCorpus(corpus: Array<{ creatorRef: string }>) {
  const distinctCreators = new Set(corpus.map((item) => item.creatorRef)).size;
  if (distinctCreators < 5) {
    return { passed: false, code: "CORPUS_TOO_NARROW", distinctCreators };
  }
  return { passed: true, distinctCreators };
}
