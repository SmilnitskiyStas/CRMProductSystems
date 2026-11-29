type Translate = (key: string, values?: Record<string, string | number>) => string;

function payloadRecord(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    return { message: value };
  } catch {
    return { message: raw };
  }
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function number(value: unknown): number | undefined {
  if (typeof value !== "number" && !text(value)) return undefined;
  const result = Number(value);
  return Number.isFinite(result) ? result : undefined;
}

export function notificationMessage(
  t: Translate,
  eventType: string,
  payload: string | null,
  title: string | null,
  formatNumber: (value: number) => string,
): string {
  const data = payloadRecord(payload);
  const message = text(data.message) ?? text(data.text) ?? text(data.description);
  const product = text(data.productName) ?? text(data.name) ?? text(data.product);

  switch (eventType) {
    case "stock.expiry_warning":
    case "stock.expiry_critical":
    case "stock.expired": {
      const days = number(data.daysLeft ?? data.days_left);
      const quantity = number(data.quantity ?? data.qty);
      const batch = text(data.batchNumber ?? data.batch_number);
      const parts = [product ?? text(title)];
      if (batch) parts.push(t("batch", { value: batch }));
      if (days !== undefined) parts.push(days < 0
        ? t("overdueDays", { days: Math.abs(days) })
        : days === 0 ? t("expiresOnAlertDate") : t("daysLeft", { days }));
      if (quantity !== undefined) parts.push(t("quantity", { value: formatNumber(quantity) }));
      return parts.filter(Boolean).join(" · ") || message || t("empty");
    }
    case "weekly_report": {
      const parts = ["safe", "warning", "critical", "expired"].flatMap((key) => {
        const count = number(data[key]);
        return count === undefined ? [] : [t(key, { value: formatNumber(count) })];
      });
      return parts.join(" · ") || message || text(title) || t("weeklyReportFallback");
    }
    case "stock.needs_verification":
      if (product) return t("needsVerification", { name: product });
      break;
  }

  return message ?? text(title) ?? t("empty");
}
