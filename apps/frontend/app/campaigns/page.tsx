import Link from "next/link";
import { Film, Radio, Search } from "lucide-react";
import type { CampaignDetail } from "@adforge/shared-types";
import { AppFrame, Label, MetricCard } from "../ui";
import { getCampaign, getCampaigns } from "../api";
import { AssetPreview } from "../AssetPreview";

async function getCampaignDetails(ids: string[]) {
  const details = await Promise.all(ids.map((id) => getCampaign(id)));
  const seen = new Set<string>();
  return details.filter((campaign): campaign is CampaignDetail => {
    if (!campaign?.id || seen.has(campaign.id)) return false;
    seen.add(campaign.id);
    return true;
  });
}

export default async function CampaignsPage() {
  const campaigns = await getCampaigns();
  const details = await getCampaignDetails(campaigns.items.map((campaign) => campaign.id));
  const assetCount = details.reduce((total, campaign) => total + campaign.assets.length, 0);
  const reviewCount = details.filter((campaign) => campaign.status === "review").length;

  return (
    <AppFrame title="Campaigns & Assets" eyebrow="Backend Control">
      <section className="metrics-grid">
        <MetricCard label="Campaigns" value={String(details.length)} detail="Loaded from the gateway." />
        <MetricCard label="Assets" value={String(assetCount)} detail="Previewable from the frontend." tone={assetCount > 0 ? "good" : "neutral"} />
        <MetricCard label="Ready" value={String(reviewCount)} detail="Waiting for owner review." tone={reviewCount > 0 ? "good" : "neutral"} />
      </section>

      <section className="grid">
        <div className="panel wide">
          <div className="panel-title"><Search size={18} /> All Campaigns</div>
          <div className="campaign-browser">
            {details.length > 0 ? details.map((campaign) => (
              <article className="campaign-browser-row" key={campaign.id}>
                <div className="campaign-browser-head">
                  <div>
                    <strong>{campaign.productTitle}</strong>
                    <span>{campaign.id}</span>
                  </div>
                  <Label tone={campaign.status === "review" || campaign.status === "complete" ? "good" : campaign.status === "failed" ? "danger" : "warn"}>
                    {campaign.status}
                  </Label>
                </div>
                <AssetPreview assets={campaign.assets} />
                <div className="campaign-browser-actions">
                  <Link href={`/campaigns/${campaign.id}`}><Film size={15} /> Open timeline</Link>
                  <span><Radio size={15} /> {campaign.events.length} events</span>
                </div>
              </article>
            )) : (
              <div className="empty-state">No campaigns have been created yet.</div>
            )}
          </div>
        </div>
      </section>
    </AppFrame>
  );
}
