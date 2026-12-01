import { ScreenScaffold } from "@/components/app/screen-scaffold";
import { AiDisclosureBanner } from "@/components/ui/ai-disclosure-banner";
import { Card } from "@/components/ui/card";

export default function PersonaStudioPage() {
  return (
    <ScreenScaffold
      title="Persona studio"
      emptyTitle="Style evidence not loaded"
      emptyBody="When material is approved, review modality coverage, relationship profiles and publish eligibility. Synthetic voice and avatar remain unavailable (ADR 0005)."
      actionHref="/app/persona"
      actionLabel="Open coverage report"
      aside={
        <Card title="Blocked modalities">
          <AiDisclosureBanner mode="simulation" compact />
          <p style={{ margin: "0.75rem 0 0", fontSize: "0.875rem", lineHeight: 1.5, color: "var(--ph-muted)" }}>
            Synthetic voice and avatar are blocked until policy and provider prerequisites are verified.
          </p>
        </Card>
      }
    />
  );
}