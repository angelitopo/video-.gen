"use client";

import { useState } from "react";
import Link from "next/link";

export function NewCampaignForm() {
  const [title, setTitle] = useState("Foldable Desk Stand");
  const [niche, setNiche] = useState("workspace");
  const [country, setCountry] = useState("US");
  const [claim, setClaim] = useState("Supports daily desk items");
  const [evidence, setEvidence] = useState("Manufacturer listing and product images show supported daily desk items.");
  const [references, setReferences] = useState(Array.from({ length: 5 }, (_, index) => `https://example.com/reference-${index + 1}`).join("\n"));
  const [videoProvider, setVideoProvider] = useState("higgsfield");
  const [imageProvider, setImageProvider] = useState("higgsfield_soul");
  const [sttProvider, setSttProvider] = useState("whisper");
  const [launchMode, setLaunchMode] = useState("run_mock_pipeline");
  const [status, setStatus] = useState("Ready");
  const [campaignId, setCampaignId] = useState<string>();

  async function submit() {
    setStatus("Saving");
    setCampaignId(undefined);
    const urls = references.split("\n").map((item) => item.trim()).filter(Boolean).slice(0, 8);
    const corpus = urls.map((sourceUrl, index) => ({
      sourceUrl,
      creatorRef: `creator-${index + 1}`
    }));
    const response = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        product: {
          title,
          niche,
          country,
          substantiatedClaims: [{ claim, evidenceNote: evidence }]
        },
        corpus,
        config: {
          videoProvider,
          imageProvider,
          sttProvider
        }
      })
    });
    if (!response.ok) {
      setStatus(response.status === 401 ? "Sign in first" : "Blocked");
      return;
    }
    const created = await response.json() as { id: string };
    setCampaignId(created.id);
    if (launchMode === "draft_only") {
      setStatus("Draft saved");
      return;
    }
    const launch = await fetch(`/api/campaigns/${created.id}/launch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        launchMode,
        corpusIds: corpus.map((item) => item.creatorRef),
        providers: { videoProvider, imageProvider, sttProvider }
      })
    });
    setStatus(launch.ok ? "Queued" : "Saved, launch blocked");
  }

  return (
    <div className="form-panel">
      <label>
        <span>Product</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <div className="form-grid">
        <label>
          <span>Niche</span>
          <input value={niche} onChange={(event) => setNiche(event.target.value)} />
        </label>
        <label>
          <span>Country</span>
          <input value={country} onChange={(event) => setCountry(event.target.value.toUpperCase())} maxLength={2} />
        </label>
      </div>
      <label>
        <span>Claim</span>
        <input value={claim} onChange={(event) => setClaim(event.target.value)} />
      </label>
      <label>
        <span>Evidence</span>
        <textarea value={evidence} onChange={(event) => setEvidence(event.target.value)} />
      </label>
      <label>
        <span>Reference links</span>
        <textarea value={references} onChange={(event) => setReferences(event.target.value)} />
      </label>
      <div className="form-grid">
        <label>
          <span>Video</span>
          <select value={videoProvider} onChange={(event) => setVideoProvider(event.target.value)}>
            <option value="higgsfield">Higgsfield</option>
            <option value="seedance">Seedance</option>
          </select>
        </label>
        <label>
          <span>Image</span>
          <select value={imageProvider} onChange={(event) => setImageProvider(event.target.value)}>
            <option value="higgsfield_soul">Higgsfield Soul</option>
            <option value="fal_flux">fal.ai Flux</option>
          </select>
        </label>
        <label>
          <span>Speech to text</span>
          <select value={sttProvider} onChange={(event) => setSttProvider(event.target.value)}>
            <option value="whisper">Whisper</option>
            <option value="elevenlabs_scribe">ElevenLabs Scribe</option>
          </select>
        </label>
        <label>
          <span>Launch</span>
          <select value={launchMode} onChange={(event) => setLaunchMode(event.target.value)}>
            <option value="run_mock_pipeline">Run mocked pipeline</option>
            <option value="queue_live_pipeline">Queue live pipeline</option>
            <option value="draft_only">Save draft only</option>
          </select>
        </label>
      </div>
      <button type="button" onClick={submit}>Create campaign</button>
      <code>{status}</code>
      {campaignId ? <Link href={`/campaigns/${campaignId}`}>Open campaign</Link> : null}
    </div>
  );
}
