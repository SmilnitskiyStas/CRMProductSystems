"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useModules } from "@/features/modules/hooks/useModules";
import { RecipeTable } from "@/features/production/components/RecipeTable";

export default function RecipesPage() {
  const t = useTranslations("Dashboard.production.moduleGate");
  const tPage = useTranslations("Dashboard.production.recipesPage");
  const { data: modulesData } = useModules();
  const isActive = !modulesData || modulesData.modules.includes("production");
  const [showInactive, setShowInactive] = useState(false);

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
    <RecipeTable
        showInactive={showInactive}
        toolbarExtra={
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              color: "#9CA3AF",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              style={{ cursor: "pointer" }}
            />
            {tPage("showInactive")}
          </label>
        }
      />
  );
}
