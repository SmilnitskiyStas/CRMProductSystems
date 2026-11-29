"use client";

import { ConsumerAppAnalyticsSection } from "@/features/consumer-app/components/ConsumerAppAnalyticsSection";
import { PageContainer } from "@/components/ui/PageContainer";
import { PageHeader } from "@/components/ui/PageHeader";

export default function ConsumerAppAnalyticsPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Аналітика застосунку"
        subtitle="Взаємодія клієнтів із каталогами, банерами та акціями без дублювання загальної аналітики продажів"
      />
      <ConsumerAppAnalyticsSection />
    </PageContainer>
  );
}
