"use client";

import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useSupplierReviews, useSupplier } from "../hooks/useMarketplace";
import { StarRating } from "./StarRating";
import { ReviewModal } from "./ReviewModal";
import { useMe } from "@/features/auth/hooks/useAuth";
import { TENANT_ROLES, hasRole } from "@/lib/roles";
import { Btn } from "@/components/ui/Btn";
import { Pagination } from "@/components/ui/Pagination";

interface Props {
  supplierId: string;
}

const PAGE_SIZE = 20;

export function SupplierReviewsTab({ supplierId }: Props) {
  const t = useTranslations("Dashboard.marketplace.reviewsTab");
  const tMarketplace = useTranslations("Dashboard.marketplace");
  const locale = useLocale();
  const intlLocale = locale === "en" ? "en-US" : "uk-UA";
  const [showModal, setShowModal] = useState(false);
  const [page, setPage] = useState(1);
  const { data, isLoading, isError } = useSupplierReviews(supplierId, page, PAGE_SIZE);
  const { data: supplier } = useSupplier(supplierId);
  const { data: me } = useMe();
  const stats = supplier?.reviewStats;

  // Only client tenants may leave reviews — the backend rejects provider team
  // (no tenant_id → 403) and supplier tenants / self-reviews (400), duplicates (409).
  const canReview = hasRole(me?.role, TENANT_ROLES);

  if (isLoading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {[...Array(3)].map((_, i) => (
          <div
            key={i}
            style={{
              height: 80,
              background: "#111827",
              borderRadius: 10,
            }}
          />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div style={{ color: "#F87171", fontSize: 13, padding: "16px 0" }}>
        {t("errorLoad")}
      </div>
    );
  }

  const total = data?.total ?? 0;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div>
      {/* Stats widget */}
      {stats && stats.total > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            flexWrap: "wrap",
            marginBottom: 16,
            padding: "12px 16px",
            background: "#111827",
            border: "1px solid #1F2937",
            borderRadius: 10,
          }}
        >
          <span style={{ color: "#E8EDF5", fontSize: 14, fontWeight: 700 }}>
            {stats.averageRating != null ? stats.averageRating.toFixed(1) : "—"}
          </span>
          <span style={{ color: "#34D399", fontSize: 12 }}>{t("positive", { count: stats.positive })}</span>
          <span style={{ color: "#9CA3AF", fontSize: 12 }}>{t("neutral", { count: stats.neutral })}</span>
          <span style={{ color: "#F87171", fontSize: 12 }}>{t("negative", { count: stats.negative })}</span>
        </div>
      )}

      {/* Header: count + leave review */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 20,
          flexWrap: "wrap",
        }}
      >
        <span style={{ color: "#9CA3AF", fontSize: 13 }}>
          {tMarketplace("reviewCount", { count: total })}
        </span>
        {canReview && (
          <Btn onClick={() => setShowModal(true)}>{t("leaveReview")}</Btn>
        )}
      </div>

      {/* Reviews list */}
      {!data || data.items.length === 0 ? (
        <div
          style={{
            textAlign: "center",
            padding: "40px 0",
            color: "hsl(var(--muted-foreground))",
            fontSize: 14,
          }}
        >
          {t("emptyNone")}{canReview ? t("emptyNoneBeFirst") : "."}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {data.items.map((review) => (
            <div
              key={review.id}
              style={{
                background: "#111827",
                border: "1px solid #1F2937",
                borderRadius: 10,
                padding: "16px 20px",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <StarRating value={review.rating} size={14} />
                <span style={{ color: "#E8EDF5", fontSize: 13, fontWeight: 600 }}>
                  {review.rating}/5
                </span>
                <span style={{ color: "#9CA3AF", fontSize: 12 }}>
                  {review.reviewerName}
                </span>
                <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 12, marginLeft: "auto" }}>
                  {new Date(review.createdAt).toLocaleDateString(intlLocale)}
                </span>
              </div>
              {review.comment && (
                <p style={{ color: "#9CA3AF", fontSize: 13, margin: 0, lineHeight: 1.6 }}>
                  {review.comment}
                </p>
              )}
              {review.replyText && (
                <div
                  style={{
                    marginTop: 4,
                    padding: "10px 14px",
                    background: "#0B111C",
                    border: "1px solid #1F2937",
                    borderRadius: 8,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ color: "#60A5FA", fontSize: 12, fontWeight: 600 }}>
                      {t("repliedLabel")}
                    </span>
                    {review.repliedAt && (
                      <span style={{ color: "hsl(var(--muted-foreground))", fontSize: 11 }}>
                        {new Date(review.repliedAt).toLocaleDateString(intlLocale)}
                      </span>
                    )}
                  </div>
                  <p style={{ color: "#9CA3AF", fontSize: 13, margin: 0, lineHeight: 1.6 }}>
                    {review.replyText}
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {data && data.total > data.pageSize && (
        <Pagination page={page} totalPages={totalPages} totalCount={total} onPageChange={setPage} />
      )}

      {/* Review modal */}
      {showModal && (
        <ReviewModal supplierId={supplierId} onClose={() => setShowModal(false)} />
      )}
    </div>
  );
}
