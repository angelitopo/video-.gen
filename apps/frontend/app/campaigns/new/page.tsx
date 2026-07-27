import { Boxes, Clapperboard, FileText, Image, RadioTower } from "lucide-react";
import { AppFrame, ActionCard, ComplianceList, MetricCard } from "../../ui";
import { NewCampaignForm } from "./NewCampaignForm";

const wizardSteps = [
  ["Product", "Choose offer and claims", FileText],
  ["References", "Add 5 creator sources", Boxes],
  ["Creative", "Make scripts and scenes", Clapperboard],
  ["Media", "Generate assets", Image],
  ["Publish", "Check and schedule", RadioTower]
] as const;

export default function NewCampaignPage() {
  return (
    <AppFrame title="New Campaign" eyebrow="Wizard">
      <section className="metrics-grid">
        <MetricCard label="Start" value="Claims" detail="Evidence required." tone="good" />
        <MetricCard label="References" value="5+" detail="Different creators." />
        <MetricCard label="Mode" value="Safe" detail="Keys unlock live calls." />
      </section>
      <section className="grid">
        <div className="panel wide">
          <div className="panel-title">Campaign Form</div>
          <NewCampaignForm />
        </div>
        <div className="panel wide">
          <div className="panel-title">Build Steps</div>
          <div className="wizard-track">
            {wizardSteps.map(([title, body, Icon], index) => (
              <div className="wizard-step" key={title}>
                <span>{index + 1}</span>
                <Icon size={20} />
                <strong>{title}</strong>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="panel">
          <div className="panel-title">Next Actions</div>
          <div className="action-list">
            <ActionCard title="Check inputs" body="Product, claims, references, and keys." />
            <ActionCard title="Start pipeline" body="Queue each step with retries." icon="data" />
          </div>
        </div>
        <div className="panel">
          <div className="panel-title">Compliance Checklist</div>
          <ComplianceList />
        </div>
      </section>
    </AppFrame>
  );
}
