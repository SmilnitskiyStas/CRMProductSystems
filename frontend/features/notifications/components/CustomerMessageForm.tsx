"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Image, MessageCircle, Send, Smartphone } from "lucide-react";
import { Btn } from "@/components/ui/Btn";
import { useCreateCustomerMessage } from "../hooks/useNotifications";
import type { CustomerMessageAudience, CustomerMessageChannel, CustomerMessageContentType, CustomerMessageDeliveryMode, MessengerProvider } from "../types";
import { useMarketingAnalyticsOverview } from "@/features/marketing-analytics/hooks/useMarketingAnalytics";
import type { MarketingAnalyticsPeriodPreset, RfmSegmentKey } from "@/features/marketing-analytics/types";
import { useStoreContext } from "@/lib/useStoreContext";
import { usePromotionCampaigns } from "@/features/consumer-app/hooks/usePromotionCampaigns";
import { useBanners } from "@/features/consumer-app/hooks/useBanners";
import { useMobileCatalogSettings } from "@/features/consumer-app/hooks/useMobileCatalogSettings";
import { useAudienceOverview } from "@/features/marketing-analytics/audience-builder/hooks/useAudienceBuilder";
import type { AudienceBuildRequest, AudienceCombineMode } from "@/features/marketing-analytics/audience-builder/types";
import { inputStyle } from "@/components/ui/fieldStyles";

const sectionStyle = {
  background: "#0D1117",
  border: "1px solid #1F2937",
  borderRadius: 12,
  padding: 24,
};

export function CustomerMessageForm() {
  const t = useTranslations("Dashboard.consumerApp.customerMessagesPage.form");
  const router = useRouter();
  const create = useCreateCustomerMessage();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [audience, setAudience] = useState<CustomerMessageAudience>("loyalty_members");
  const [channels, setChannels] = useState<CustomerMessageChannel[]>(["push"]);
  const [messengerProvider, setMessengerProvider] = useState<MessengerProvider>("telegram");
  const [rfmPeriod, setRfmPeriod] = useState<MarketingAnalyticsPeriodPreset>("6m");
  const [rfmSegment, setRfmSegment] = useState<RfmSegmentKey>("AtRisk");
  const [contentType, setContentType] = useState<CustomerMessageContentType | "none">("none");
  const [contentId, setContentId] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const sixMonthsAgo = new Date(new Date().setMonth(new Date().getMonth() - 6)).toISOString().slice(0, 10);
  const [purchaseFrom, setPurchaseFrom] = useState(sixMonthsAgo);
  const [purchaseTo, setPurchaseTo] = useState(today);
  const [purchaseTerms, setPurchaseTerms] = useState("");
  const [purchaseMode, setPurchaseMode] = useState<AudienceCombineMode>("Any");
  const [minQuantity, setMinQuantity] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<CustomerMessageDeliveryMode>("draft");
  const [scheduledAt, setScheduledAt] = useState("");
  const promotions = usePromotionCampaigns();
  const banners = useBanners();
  const catalogs = useMobileCatalogSettings();
  const storeIds = useStoreContext((state) => state.selectedStoreIds);
  const rfmFilters = useMemo(() => ({ period: rfmPeriod, storeIds: [...storeIds].sort() }), [rfmPeriod, storeIds]);
  const rfmOverview = useMarketingAnalyticsOverview(rfmFilters, audience === "rfm_segment");
  const selectedRfm = rfmOverview.data?.segments.find((segment) => segment.key === rfmSegment);
  const contentItems = contentType === "promotion"
    ? (promotions.data ?? []).map((item) => ({ id: item.id, title: item.title, imageUrl: item.imageUrl }))
    : contentType === "banner"
      ? (banners.data ?? []).map((item) => ({ id: item.id, title: item.title, imageUrl: item.imageUrl }))
      : contentType === "catalog"
        ? (catalogs.data ?? []).map((item) => ({ id: item.id, title: item.title, imageUrl: item.bannerUrl }))
        : [];
  const selectedContent = contentItems.find((item) => item.id === contentId);
  const contentLoading = contentType === "promotion" ? promotions.isLoading : contentType === "banner" ? banners.isLoading : contentType === "catalog" ? catalogs.isLoading : false;
  const parsedPurchaseTerms = useMemo(() => purchaseTerms.split(",").map((term) => term.trim()).filter(Boolean), [purchaseTerms]);
  const purchaseRequest = useMemo<AudienceBuildRequest>(() => ({
    from: purchaseFrom, to: purchaseTo, storeIds: storeIds.length ? storeIds : null,
    terms: parsedPurchaseTerms.map((text) => ({ kind: "Text", text, categoryId: null })),
    mode: purchaseMode, minQuantity: minQuantity ? Number(minQuantity) : null,
    minAmount: minAmount ? Number(minAmount) : null, excludedItemIds: null,
    page: 1, pageSize: 20, sortBy: null, sortDescending: true, canViewUnmaskedPii: false,
  }), [purchaseFrom, purchaseTo, storeIds, parsedPurchaseTerms, purchaseMode, minQuantity, minAmount]);
  const purchaseOverview = useAudienceOverview(purchaseRequest, audience === "purchase_history" && parsedPurchaseTerms.length > 0 && purchaseFrom <= purchaseTo);

  const previewAudience = audience === "rfm_segment"
    ? t("segmentSummary", { segment: t("segments." + rfmSegment), count: selectedRfm?.customerCount ?? 0 })
    : audience === "purchase_history"
      ? t("segmentSummary", { segment: t("purchaseHistory"), count: purchaseOverview.data?.participantsCount ?? 0 })
      : t(audience === "all_customers" ? "allCustomers" : "loyaltyMembers");

  const toggle = (channel: CustomerMessageChannel) => setChannels((current) =>
    current.includes(channel) ? current.filter((item) => item !== channel) : [...current, channel]);

  const submit = () => create.mutate(
    {
      title,
      message,
      audience,
      channels,
      ...(channels.includes("messenger") ? { messengerProvider } : {}),
      ...(audience === "rfm_segment" ? { rfmAudience: { segment: rfmSegment, period: rfmPeriod, storeIds, estimatedRecipients: selectedRfm?.customerCount ?? 0 } } : {}),
      ...(audience === "purchase_history" ? { purchaseAudience: {
        from: purchaseFrom, to: purchaseTo, storeIds, terms: purchaseRequest.terms,
        mode: purchaseMode, minQuantity: purchaseRequest.minQuantity, minAmount: purchaseRequest.minAmount,
        estimatedRecipients: purchaseOverview.data?.participantsCount ?? 0,
      } } : {}),
      ...(contentType !== "none" && contentId ? { content: { type: contentType, id: contentId } } : {}),
      deliveryMode,
      ...(deliveryMode === "scheduled" && scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}),
    },
    { onSuccess: () => router.push("/consumer-app/messages") },
  );

  const invalid = !title.trim() || !message.trim() || channels.length === 0 ||
    (audience === "rfm_segment" && (!rfmOverview.data || rfmOverview.isError)) ||
    (audience === "purchase_history" && (parsedPurchaseTerms.length === 0 || purchaseFrom > purchaseTo || !purchaseOverview.data || purchaseOverview.isError));
  const formInvalid = invalid || (contentType !== "none" && !contentId) ||
    (deliveryMode === "scheduled" && (!scheduledAt || new Date(scheduledAt) <= new Date()));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(280px, 1fr)", gap: 20, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <section style={sectionStyle}>
          <h2 style={{ color: "#E8EDF5", fontSize: 15, margin: "0 0 4px" }}>{t("contentTitle")}</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: 12, margin: "0 0 18px" }}>{t("contentHint")}</p>
          <label style={{ display: "block", color: "#CBD5E1", fontSize: 13 }}>{t("title")}
            <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={t("titlePlaceholder")} style={{ ...inputStyle, marginTop: 7 }}/>
          </label>
          <label style={{ display: "block", color: "#CBD5E1", fontSize: 13, marginTop: 16 }}>{t("message")}
            <textarea value={message} maxLength={2000} rows={7} onChange={(e) => setMessage(e.target.value)} placeholder={t("messagePlaceholder")} style={{ ...inputStyle, marginTop: 7, resize: "vertical" }}/>
            <span style={{ display: "block", textAlign: "right", color: "hsl(var(--muted-foreground))", fontSize: 11, marginTop: 4 }}>{message.length}/2000</span>
          </label>
        </section>

        <section style={sectionStyle}>
          <h2 style={{ color: "#E8EDF5", fontSize: 15, margin: "0 0 4px" }}>{t("linkedContent")}</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: 12, margin: "0 0 18px" }}>{t("linkedHint")}</p>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(180px, 1fr) minmax(260px, 2fr)", gap: 12 }}>
            <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("contentType")}
              <select value={contentType} onChange={(e) => { setContentType(e.target.value as CustomerMessageContentType | "none"); setContentId(""); }} style={{ ...inputStyle, marginTop: 7 }}>
                <option value="none">{t("noLink")}</option><option value="promotion">{t("promotion")}</option><option value="banner">{t("banner")}</option><option value="catalog">{t("catalog")}</option>
              </select>
            </label>
            <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("linkedItem")}
              <select value={contentId} onChange={(e) => setContentId(e.target.value)} disabled={contentType === "none" || contentLoading} style={{ ...inputStyle, marginTop: 7 }}>
                <option value="">{contentLoading ? t("loading") : contentType === "none" ? t("chooseType") : t("chooseItem")}</option>
                {contentItems.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
          </div>
        </section>

        <section style={sectionStyle}>
          <h2 style={{ color: "#E8EDF5", fontSize: 15, margin: "0 0 4px" }}>{t("audience")}</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: 12, margin: "0 0 18px" }}>{t("audienceHint")}</p>
          <label style={{ display: "block", color: "#CBD5E1", fontSize: 13 }}>{t("sendTo")}
            <select value={audience} onChange={(e) => setAudience(e.target.value as CustomerMessageAudience)} style={{ ...inputStyle, marginTop: 7 }}>
              <option value="loyalty_members">{t("loyaltyMembers")}</option>
              <option value="all_customers">{t("allCustomers")}</option>
              <option value="rfm_segment">{t("rfmAudience")}</option>
              <option value="purchase_history">{t("purchaseHistory")}</option>
            </select>
          </label>
          {audience === "rfm_segment" && <div style={{ display: "grid", gridTemplateColumns: "minmax(180px, 1fr) minmax(240px, 2fr)", gap: 12, marginTop: 16 }}>
            <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("analysisPeriod")}
              <select value={rfmPeriod} onChange={(e) => setRfmPeriod(e.target.value as MarketingAnalyticsPeriodPreset)} style={{ ...inputStyle, marginTop: 7 }}><option value="3m">{t("last3")}</option><option value="6m">{t("last6")}</option><option value="12m">{t("last12")}</option><option value="all">{t("allTime")}</option></select>
            </label>
            <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("rfmSegment")}
              <select value={rfmSegment} onChange={(e) => setRfmSegment(e.target.value as RfmSegmentKey)} disabled={rfmOverview.isLoading || rfmOverview.isError} style={{ ...inputStyle, marginTop: 7 }}>
                {(rfmOverview.data?.segments ?? []).map((segment) => <option key={segment.key} value={segment.key}>{t("segmentOption", { segment: t("segments." + segment.key), count: segment.customerCount })}</option>)}
              </select>
            </label>
            <div style={{ gridColumn: "1 / -1", border: "1px solid #1E3A5F", background: "#0F172A", borderRadius: 8, padding: "11px 12px", color: "#93C5FD", fontSize: 12 }}>
              {rfmOverview.isLoading ? t("estimating") : rfmOverview.isError ? t("rfmError") : <>{t("estimatedRecipients", { count: selectedRfm?.customerCount ?? 0 })} · {storeIds.length === 0 ? t("allStores") : t("selectedStores", { count: storeIds.length })}</>}
            </div>
          </div>}
          {audience === "purchase_history" && <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, marginTop: 16 }}>
            <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("dateFrom")}<input type="date" value={purchaseFrom} max={purchaseTo} onChange={(e) => setPurchaseFrom(e.target.value)} style={{ ...inputStyle, marginTop: 7 }}/></label>
            <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("dateTo")}<input type="date" value={purchaseTo} min={purchaseFrom} max={today} onChange={(e) => setPurchaseTo(e.target.value)} style={{ ...inputStyle, marginTop: 7 }}/></label>
            <label style={{ gridColumn: "1 / -1", color: "#CBD5E1", fontSize: 13 }}>{t("terms")}
              <input value={purchaseTerms} onChange={(e) => setPurchaseTerms(e.target.value)} placeholder={t("termsPlaceholder")} style={{ ...inputStyle, marginTop: 7 }}/>
              <span style={{ display: "block", color: "hsl(var(--muted-foreground))", fontSize: 11, marginTop: 4 }}>{t("termsHint")}</span>
            </label>
            <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("matchRule")}<select value={purchaseMode} onChange={(e) => setPurchaseMode(e.target.value as AudienceCombineMode)} style={{ ...inputStyle, marginTop: 7 }}><option value="Any">{t("matchAny")}</option><option value="All">{t("matchAll")}</option></select></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("minQuantity")}<input type="number" min="0" value={minQuantity} onChange={(e) => setMinQuantity(e.target.value)} style={{ ...inputStyle, marginTop: 7 }}/></label>
              <label style={{ color: "#CBD5E1", fontSize: 13 }}>{t("minAmount")}<input type="number" min="0" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} style={{ ...inputStyle, marginTop: 7 }}/></label>
            </div>
            <div style={{ gridColumn: "1 / -1", border: "1px solid #1E3A5F", background: "#0F172A", borderRadius: 8, padding: "11px 12px", color: "#93C5FD", fontSize: 12 }}>
              {parsedPurchaseTerms.length === 0 ? t("purchaseEmpty") : purchaseOverview.isLoading ? t("purchaseLoading") : purchaseOverview.isError ? t("purchaseError") : t("purchaseSummary", { customers: purchaseOverview.data?.participantsCount ?? 0, items: purchaseOverview.data?.itemsInSelectionCount ?? 0 })}
            </div>
          </div>}
        </section>

        <section style={sectionStyle}>
          <h2 style={{ color: "#E8EDF5", fontSize: 15, margin: "0 0 4px" }}>{t("channels")}</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: 12, margin: "0 0 18px" }}>{t("channelsHint")}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
            {([{ id: "push", icon: <Smartphone size={18}/> }, { id: "messenger", icon: <MessageCircle size={18}/> }, { id: "sms", icon: <Send size={18}/> }] as const).map((item) => (
              <div key={item.id} style={{ display: "grid", alignContent: "start", gap: 6 }}>
                <Btn variant={channels.includes(item.id) ? "primary" : "ghost"} aria-pressed={channels.includes(item.id)} aria-describedby={item.id + "-channel-status"} icon={item.icon} onClick={() => toggle(item.id)} style={{ justifyContent: "center", padding: 12 }}>{t(item.id)}</Btn>
                <p id={item.id + "-channel-status"} style={{ color: "var(--text-secondary)", fontSize: 12, margin: 0, textAlign: "center" }}>
                  {t(item.id === "push" ? "pushStatus" : "providerPending")}
                </p>
              </div>
            ))}
          </div>
          {channels.includes("messenger") && <label style={{ display: "block", color: "#CBD5E1", fontSize: 13, marginTop: 16 }}>{t("messenger")}
            <select value={messengerProvider} onChange={(e) => setMessengerProvider(e.target.value as MessengerProvider)} style={{ ...inputStyle, marginTop: 7 }}><option value="telegram">Telegram</option><option value="viber">Viber</option><option value="whatsapp">WhatsApp</option></select>
          </label>}
          {channels.includes("sms") && <dl style={{ margin: "16px 0 0", color: "var(--text-secondary)", fontSize: 12 }}>
            <dt style={{ fontWeight: 600 }}>{t("smsBalance")}</dt>
            <dd style={{ margin: "4px 0 0" }}>{t("smsBalanceUnavailable")}</dd>
          </dl>}
        </section>

        <section style={sectionStyle}>
          <h2 style={{ color: "#E8EDF5", fontSize: 15, margin: "0 0 4px" }}>{t("timing")}</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: 12, margin: "0 0 18px" }}>{t("deliveryHint")}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
            {([{ id: "draft", label: t("saveDraft") }, { id: "send_now", label: t("sendNow") }, { id: "scheduled", label: t("schedule") }] as const).map((item) => <Btn key={item.id} variant={deliveryMode === item.id ? "primary" : "ghost"} onClick={() => setDeliveryMode(item.id)} style={{ justifyContent: "center", padding: 12 }}>{item.label}</Btn>)}
          </div>
          {deliveryMode === "scheduled" && <label style={{ display: "block", color: "#CBD5E1", fontSize: 13, marginTop: 16 }}>{t("dateTime")}<input type="datetime-local" value={scheduledAt} min={new Date(Date.now() + 60_000).toISOString().slice(0, 16)} onChange={(e) => setScheduledAt(e.target.value)} style={{ ...inputStyle, marginTop: 7 }}/></label>}
        </section>
      </div>

      <aside style={{ ...sectionStyle, position: "sticky", top: 20 }}>
        <h2 style={{ color: "#E8EDF5", fontSize: 15, margin: "0 0 14px" }}>{t("preview")}</h2>
        <div style={{ background: "#111827", border: "1px solid #263244", borderRadius: 12, padding: 16 }}>
          {selectedContent?.imageUrl && <img src={selectedContent.imageUrl} alt="" style={{ width: "100%", maxHeight: 150, objectFit: "cover", borderRadius: 8, marginBottom: 12 }}/>} 
          <strong style={{ display: "block", color: "#F3F4F6", fontSize: 14 }}>{title.trim() || t("previewTitle")}</strong>
          <p style={{ color: "#9CA3AF", fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "8px 0 0" }}>{message.trim() || t("previewBody")}</p>
        </div>
        <div style={{ color: "var(--text-secondary)", fontSize: 12, lineHeight: 1.6, marginTop: 14 }}><div>{t("previewAudience", { audience: previewAudience })}</div><div>{t("channelCount", { count: channels.length })}</div>{selectedContent && <div style={{ display: "flex", gap: 5, alignItems: "center" }}><Image size={12}/> {selectedContent.title}</div>}</div>
        {create.isError && <p style={{ color: "#FCA5A5", fontSize: 13 }}>{t("saveError")}</p>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}><Btn variant="ghost" onClick={() => router.push("/consumer-app/messages")}>{t("cancel")}</Btn><Btn disabled={formInvalid || create.isPending} onClick={submit}>{create.isPending ? t("saving") : deliveryMode === "draft" ? t("createDraft") : deliveryMode === "scheduled" ? t("schedule") : t("prepare")}</Btn></div>
      </aside>
    </div>
  );
}
