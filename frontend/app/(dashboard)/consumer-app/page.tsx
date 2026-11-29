"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Award, Clock3, Gift, Hourglass, ShieldOff, Trophy } from "lucide-react";
import { useMe } from "@/features/auth/hooks/useAuth";
import { AccessDenied } from "@/components/AccessDenied";
import { AT_LEAST_ENTERPRISE_ADMIN, hasRole } from "@/lib/roles";
import { BonusProgramSection } from "@/features/consumer-app/components/BonusProgramSection";
import { TierLadderSection } from "@/features/consumer-app/components/TierLadderSection";
import { SectionTabs } from "@/features/consumer-app/components/SectionTabs";
import { PageContainer } from "@/components/ui/PageContainer";
import { PageHeader } from "@/components/ui/PageHeader";

/**
 * TASK-500: standalone "Consumer App" management area (product decision — deliberately its own
 * sidebar group, not a Settings tab or a modal). Originally a single page stacking every section
 * (bonus program, banners, promo products, catalog); TASK-525 split it into one page per section
 * — see Sidebar.tsx's "consumer_app" group and the sibling `banners/`, `promotions/`, `catalog/`
 * routes next to this file. This route keeps the bonus/loyalty program section only.
 *
 * Gated to AT_LEAST_ENTERPRISE_ADMIN — mirrors the backend's own
 * `[Authorize(Policy = AppPolicies.AtLeastEnterpriseAdmin)]` on LoyaltySettingsController
 * exactly (provider, enterprise_admin). No module-key gating: the backend endpoint itself has no
 * `[RequireModule]` guard, so none is added here either.
 */
export default function ConsumerAppPage() {
  const t = useTranslations("Dashboard.consumerApp.page");
  const { data: me } = useMe();
  const roleAccess = me ? hasRole(me.role, AT_LEAST_ENTERPRISE_ADMIN) : null;
  const [activeSection, setActiveSection] = useState<"general" | "tiers" | "expiration" | "exclusions" | "rewards" | "lifetime">("general");

  if (roleAccess === false) {
    return <AccessDenied title={t("title")} />;
  }
  if (roleAccess === null) {
    // Still waiting on useMe() — avoid a denied-then-granted flash.
    return null;
  }

  return (
    <PageContainer>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <SectionTabs items={[
        { key: "general", label: t("tabs.general"), icon: <Gift size={15} /> },
        { key: "tiers", label: t("tabs.tiers"), icon: <Trophy size={15} /> },
        { key: "expiration", label: t("tabs.expiration"), icon: <Clock3 size={15} /> },
        { key: "exclusions", label: t("tabs.exclusions"), icon: <ShieldOff size={15} /> },
        { key: "rewards", label: t("tabs.rewards"), icon: <Award size={15} /> },
        { key: "lifetime", label: t("tabs.lifetime"), icon: <Hourglass size={15} /> },
      ]} activeKey={activeSection} onChange={setActiveSection} ariaLabel={t("tabs.label")} marginBottom={0} />

      <div role="tabpanel" hidden={activeSection === "tiers"}>
        <BonusProgramSection section={activeSection === "tiers" ? "general" : activeSection} />
      </div>
      <div role="tabpanel" hidden={activeSection !== "tiers"}>
        <TierLadderSection />
      </div>
    </PageContainer>
  );
}
