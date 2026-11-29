"use client";

import { PageContainer } from "@/components/ui/PageContainer";
import { RulesList } from "@/features/promotion-rules/components/RulesList";
import { BenefitCodes } from "@/features/promotion-rules/components/BenefitCodes";

export default function PromotionRulesPage() {
  return (
    <PageContainer>
      <RulesList />
      <BenefitCodes />
    </PageContainer>
  );
}
