"use client";

// Legacy route — redirect to new /locations/:id/floor-plan
import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { PageContainer } from "@/components/ui/PageContainer";

export default function LegacyFloorPlanPage() {
  const t = useTranslations("Dashboard.stores");
  const params = useParams<{ id: string }>();
  const router = useRouter();

  useEffect(() => {
    router.replace(`/locations/${params.id}/floor-plan`);
  }, [params.id, router]);

  return (
    <PageContainer>
      <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 13, textAlign: "center", padding: "48px 0" }}>
        {t("redirecting")}
      </div>
    </PageContainer>
  );
}
