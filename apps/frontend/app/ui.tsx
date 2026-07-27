import Link from "next/link";
import {
  Activity,
  BrainCircuit,
  Boxes,
  Film,
  CheckCircle2,
  CircleDot,
  Clock3,
  Database,
  FileCheck,
  Home,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Workflow
} from "lucide-react";

const nav = [
  { href: "/", label: "Dashboard", icon: Home },
  { href: "/campaigns", label: "Campaigns", icon: Film },
  { href: "/explore", label: "Explore", icon: Search },
  { href: "/campaigns/new", label: "New Campaign", icon: Boxes },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/login", label: "Login", icon: ShieldCheck }
];

export function AppFrame({ title, eyebrow, children }: { title: string; eyebrow: string; children: React.ReactNode }) {
  return (
    <main className="shell">
      <nav className="nav">
        <strong>ADFORGE</strong>
        <div>
          {nav.map((item) => {
            const Icon = item.icon;
            return (
              <Link href={item.href} key={item.href}>
                <Icon size={15} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
      <section className="topbar">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
        </div>
        <div className="status"><ShieldCheck size={18} /> G1-G6 enforced</div>
      </section>
      {children}
    </main>
  );
}

export function EmptyPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="panel">
      <div className="panel-title"><Activity size={18} /> {title}</div>
      <p>{body}</p>
    </div>
  );
}

export function MetricCard({ label, value, detail, tone = "neutral" }: {
  label: string;
  value: string;
  detail: string;
  tone?: "neutral" | "good" | "warn";
}) {
  return (
    <div className={`metric-card ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{detail}</p>
    </div>
  );
}

export function Label({ children, tone = "neutral" }: {
  children: React.ReactNode;
  tone?: "neutral" | "good" | "warn" | "danger";
}) {
  return <span className={`label ${tone}`}>{children}</span>;
}

export function PipelineStage({ index, title, status, detail }: {
  index: number;
  title: string;
  status: "ready" | "waiting" | "running";
  detail: string;
}) {
  const Icon = status === "ready" ? CheckCircle2 : status === "running" ? Radio : Clock3;
  return (
    <div className={`stage-card ${status}`}>
      <div className="stage-head">
        <span>{index}</span>
        <Icon size={17} />
      </div>
      <strong>{title}</strong>
      <Label tone={status === "ready" ? "good" : status === "running" ? "neutral" : "warn"}>
        {status === "ready" ? "Ready" : status === "running" ? "Active" : "Needs input"}
      </Label>
      <p>{detail}</p>
    </div>
  );
}

export function EventStream({ events }: { events: Array<{ service: string; action: string; status: string }> }) {
  return (
    <div className="event-stream">
      {events.map((event) => (
        <div className="event-row" key={`${event.service}-${event.action}`}>
          <CircleDot size={15} />
          <div>
            <strong>{event.service}</strong>
            <span>{event.action}</span>
          </div>
          <code>{event.status}</code>
        </div>
      ))}
    </div>
  );
}

export function ProviderCard({ name, env, purpose, ready = false }: {
  name: string;
  env: string;
  purpose: string;
  ready?: boolean;
}) {
  return (
    <div className={`provider-card ${ready ? "ready" : "waiting"}`}>
      <div>
        <strong>{name}</strong>
        <Label tone={ready ? "good" : "warn"}>{ready ? "Ready" : "Needs key"}</Label>
        <p>{purpose}</p>
      </div>
      <code>{env}</code>
    </div>
  );
}

export function AgentReviewPanel({ reviews }: {
  reviews: Array<{
    id: string;
    label: string;
    specialty: string;
    confidence: number;
    verdict: "improve" | "ready" | "blocked";
    summary: string;
    recommendations: string[];
  }>;
}) {
  if (reviews.length === 0) {
    return (
      <div className="agent-empty">
        <BrainCircuit size={18} />
        <span>Agent reviews will appear after transcript patterns are ready.</span>
      </div>
    );
  }

  return (
    <div className="agent-grid">
      {reviews.map((review) => (
        <div className={`agent-card ${review.verdict}`} key={review.id}>
          <div className="agent-card-head">
            <BrainCircuit size={18} />
            <div>
              <strong>{review.label}</strong>
              <span>{review.specialty}</span>
            </div>
            <Label tone={review.verdict === "ready" ? "good" : review.verdict === "blocked" ? "danger" : "warn"}>
              {review.verdict}
            </Label>
          </div>
          <p>{review.summary}</p>
          <div className="confidence-bar" aria-label={`${Math.round(review.confidence * 100)} percent confidence`}>
            <span style={{ width: `${Math.round(review.confidence * 100)}%` }} />
          </div>
          <ul>
            {review.recommendations.slice(0, 3).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function MistakeBucketPanel({ mistakes }: {
  mistakes: Array<{
    id: string;
    sourceRef: string;
    mistake: string;
    avoidanceRule: string;
    severity: "low" | "medium" | "high";
    evidence: string;
  }>;
}) {
  if (mistakes.length === 0) {
    return (
      <div className="agent-empty">
        <ShieldCheck size={18} />
        <span>Bottom-video mistakes will appear after transcript review.</span>
      </div>
    );
  }

  return (
    <div className="mistake-list">
      {mistakes.map((mistake) => (
        <div className={`mistake-row ${mistake.severity}`} key={mistake.id}>
          <div>
            <strong>{mistake.mistake}</strong>
            <span>{mistake.evidence}</span>
          </div>
          <Label tone={mistake.severity === "high" ? "danger" : mistake.severity === "medium" ? "warn" : "neutral"}>
            {mistake.severity}
          </Label>
          <p>{mistake.avoidanceRule}</p>
          <code>{mistake.sourceRef}</code>
        </div>
      ))}
    </div>
  );
}

export function ActionCard({ title, body, icon = "workflow" }: {
  title: string;
  body: string;
  icon?: "workflow" | "data" | "spark";
}) {
  const Icon = icon === "data" ? Database : icon === "spark" ? Sparkles : Workflow;
  return (
    <div className="action-card">
      <Icon size={20} />
      <div>
        <strong>{title}</strong>
        <p>{body}</p>
      </div>
    </div>
  );
}

export function ComplianceList() {
  const items = [
    "Claims have evidence",
    "References use 5+ creators",
    "Scripts pass checks",
    "Assets keep AI label",
    "Captions disclose AI",
    "Posts are marked as ads"
  ];
  return (
    <div className="checklist">
      {items.map((item) => (
        <div key={item}><FileCheck size={16} /> {item}</div>
      ))}
    </div>
  );
}
