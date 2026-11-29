import { createTranslator } from "next-intl";
import { expect, it } from "vitest";
import en from "@/messages/en.json";
import { notificationMessage } from "./notificationMessage";

const t = createTranslator({ locale: "en", messages: en.Dashboard.notifications.history.payload });
const formatNumber = new Intl.NumberFormat("en").format;

it("formats legacy expiry warnings even when their payload has no product name", () => {
  const payload = JSON.stringify({ type: "expiry_alert", status: "warning", daysLeft: 11, quantity: "6.40" });
  expect(notificationMessage(t, "stock.expiry_warning", payload, null, formatNumber))
    .toBe("11 days until expiry at time of alert · Quantity: 6.4");
});

it("includes the product, batch and recorded expiry for named stock alerts", () => {
  const payload = JSON.stringify({ productName: "Milk", batchNumber: "A1", daysLeft: -1, quantity: 0 });
  expect(notificationMessage(t, "stock.expired", payload, null, formatNumber))
    .toBe("Milk · Batch: A1 · 1 day past expiry at time of alert · Quantity: 0");
});

it("uses human-readable text without showing raw payload fields for other events", () => {
  expect(notificationMessage(t, "unknown", '{"message":"A readable note","tenantId":"hidden"}', null, formatNumber))
    .toBe("A readable note");
  expect(notificationMessage(t, "unknown", '{"status":"warning"}', null, formatNumber))
    .toBe("No message details");
});
