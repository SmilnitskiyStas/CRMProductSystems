import type { Metadata } from "next";
import { CompetitorPricesPage } from "@/features/competitor-prices/components/CompetitorPricesPage";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function Page() {
  return <CompetitorPricesPage />;
}
