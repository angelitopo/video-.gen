import { AgentReviewPanel, AppFrame, MetricCard, MistakeBucketPanel, PipelineStage } from "../../ui";
import { getCampaign } from "../../api";
import { LiveEventStream } from "../../LiveEventStream";
import { AssetPreview } from "../../AssetPreview";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await getCampaign(id);
  const passedScripts = campaign.scripts.filter((script) => script.lintStatus === "passed").length;
  const labeledAssets = campaign.assets.filter((asset) => asset.aigcLabel).length;

  return (
    <AppFrame title="Campaign Timeline" eyebrow="Campaign">
      <section className="metrics-grid">
        <MetricCard label="Status" value={campaign.status} detail={campaign.productTitle} />
        <MetricCard label="Agents" value={String(campaign.agentReviews.length)} detail="Specialist reviews." />
        <MetricCard label="Avoided" value={String(campaign.mistakePatterns.length)} detail="Bottom-video mistakes." tone="warn" />
        <MetricCard label="Scripts" value={`${passedScripts}/${campaign.scripts.length}`} detail="Passed checks." tone="good" />
        <MetricCard label="Assets" value={`${labeledAssets}/${campaign.assets.length}`} detail="AI label kept." tone="good" />
      </section>
      <section className="grid">
        <div className="panel wide">
          <div className="panel-title">Timeline</div>
          <div className="stage-grid five">
            {campaign.stages.map((stage, index) => (
              <PipelineStage
                key={stage.id}
                index={index + 1}
                title={stage.label}
                detail={stage.detail}
                status={stage.status === "done" ? "ready" : stage.status === "active" ? "running" : "waiting"}
              />
            ))}
          </div>
        </div>
        <div className="panel">
          <div className="panel-title">Activity</div>
          <LiveEventStream campaignId={campaign.id} initialEvents={campaign.events.map((event) => ({
            id: event.id,
            service: event.service,
            action: event.action,
            status: event.status
          }))} />
        </div>
        <div className="panel">
          <div className="panel-title">Asset Preview</div>
          <AssetPreview assets={campaign.assets} />
        </div>
        <div className="panel wide">
          <div className="panel-title">Agent Review Wave</div>
          <AgentReviewPanel reviews={campaign.agentReviews} />
        </div>
        <div className="panel">
          <div className="panel-title">Mistake Bucket</div>
          <MistakeBucketPanel mistakes={campaign.mistakePatterns} />
        </div>
      </section>
    </AppFrame>
  );
}
