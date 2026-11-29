"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { BarChart2 } from "lucide-react";

interface Props {
  productId: string;
  size?: number;
  style?: React.CSSProperties;
}

export function ProductAnalyticsLink({ productId, size = 13, style }: Props) {
  const t = useTranslations("Dashboard.ui.productAnalyticsLink");
  return (
    <Link
      href={`/inventory/${productId}?tab=analytics`}
      title={t("title")}
      onClick={(e) => e.stopPropagation()}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: "transparent",
        border: "1px solid #1F2937",
        borderRadius: 6,
        padding: "4px 7px",
        color: "var(--text-secondary)",
        textDecoration: "none",
        flexShrink: 0,
        transition: "color 0.1s, border-color 0.1s",
        ...style,
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLElement).style.color = "#38BDF8";
        (e.currentTarget as HTMLElement).style.borderColor = "#38BDF8";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.color = "var(--text-secondary)";
        (e.currentTarget as HTMLElement).style.borderColor = "#1F2937";
      }}
    >
      <BarChart2 size={size} />
    </Link>
  );
}
