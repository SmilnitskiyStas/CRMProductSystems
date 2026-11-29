"use client";

import { useTranslations } from "next-intl";
import { useModules } from "@/features/modules/hooks/useModules";
import { PageContainer } from "@/components/ui/PageContainer";
import { ServiceCatalogTable } from "@/features/auto-service/components/ServiceCatalogTable";

export default function AutoServiceCatalogPage() {
  const t = useTranslations("Dashboard.autoService.moduleGate");
  const { data: modulesData } = useModules();
  const isActive = !modulesData || modulesData.modules.includes("auto_service");

  if (!isActive) {
    return (
      <div
        style={{
          padding: "80px 32px",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
        }}
      >
        <div style={{ fontSize: 40 }}>🔒</div>
        <h2 style={{ color: "#E8EDF5", fontSize: 20, fontWeight: 700, margin: 0 }}>
          {t("title")}
        </h2>
        <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 14, maxWidth: 440 }}>
          {t("body")}
        </p>
      </div>
    );
  }

  return (
    <PageContainer style={{ maxWidth: 1100 }}>
      <ServiceCatalogTable />
    </PageContainer>
  );
}
