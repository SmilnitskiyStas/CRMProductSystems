namespace ShelfGuard.Domain.Constants;

/// <summary>
/// Definition of a single capability key for the "assign role templates" UI (TASK-346).
/// </summary>
public sealed record TenantRoleCapabilityDefinition(string Key, string LabelUa);

/// <summary>
/// A specialty group of capabilities (e.g. "HR", "Бухгалтер / Фінансист", "Закупка").
/// </summary>
public sealed record TenantRoleCapabilityGroup(string Specialty, IReadOnlyList<TenantRoleCapabilityDefinition> Capabilities);

/// <summary>
/// Granular capability keys grantable via a <see cref="Entities.TenantRole"/> template
/// (ADR-020, TASK-345/346). Format "module.action", same shape as
/// <see cref="TenantUserPermissions"/> but resolved through
/// <see cref="Entities.User.TenantRoleId"/> → <see cref="Entities.TenantRole.Capabilities"/>
/// instead of a per-user override dict, and carried in the JWT "capabilities" claim
/// (comma-joined — see <c>JwtService.GenerateAccessToken</c>, same shape as the existing
/// "permissions" claim).
///
/// Checked by <c>RoleOrCapabilityRequirement</c> / <c>RoleOrCapabilityHandler</c>
/// (backend/ShelfGuard.Infrastructure/Authorization) as an OR alongside each action's
/// existing role array — a capability never replaces or loosens the existing role gate for
/// roles that don't hold it, it only adds an alternate path in.
///
/// <c>legal_entities.manage</c> deliberately has NO constant here — per ADR-020 point 3 it
/// reuses <see cref="TenantUserPermissions.LegalEntitiesManage"/> as-is (same string, same
/// grant mechanics), so there is exactly one definition for that key, not two. It IS included
/// in <see cref="All"/> and <see cref="Groups"/> so template validation/UI still surface it.
/// </summary>
public static class TenantRoleCapabilities
{
    // Pricing keeps its stock/manager role floor even with an explicit capability.
    public const string LabelsPreview = "labels.preview";
    public const string LabelsTemplatesManage = "labels.templates.manage";
    public const string LabelsPrint = "labels.print";
    public const string LabelsBulk = "labels.bulk";
    public const string LabelsAudit = "labels.audit";
    public const string LabelsPrintersManage = "labels.printers.manage";
    public const string PricingView = "pricing.view";
    public const string PricingManage = "pricing.manage";
    public const string ProductionView = "production.view";
    public const string ProductionManage = "production.manage";
    public const string ProductionComplete = "production.complete";
    public const string ProductionCancel = "production.cancel";
    public const string AiAssistantUse = "ai_assistant.use";
    // ── HR ────────────────────────────────────────────────────────────────

    /// <summary>Invite/update/deactivate users on UsersController. Deliberately excludes
    /// permission overrides, temporary access grants, and tenant-role assignment — those stay
    /// AtLeastEnterpriseAdmin-only with no capability bypass (anti-escalation, ADR-020 point 3/6).</summary>
    public const string UsersManage = "users.manage";

    /// <summary>Create/update/delete schedules and shifts on SchedulesController.</summary>
    public const string SchedulesManage = "schedules.manage";

    // ── Бухгалтер / Фінансист ────────────────────────────────────────────

    /// <summary>Read-only access to every GET on AnalyticsController (the whole controller is read-only).</summary>
    public const string AnalyticsView = "analytics.view";
    public const string ConsumerAppAnalyticsView = "consumer_app.analytics.view";

    /// <summary>
    /// Widens <c>AnalyticsAuthorization.CanViewMargin</c>'s (backend/ShelfGuard.Infrastructure/
    /// Authorization) network_manager+ default floor down to a lower-ranked role holding this
    /// capability — same "role check ORs a capability" shape as every other row in this group.
    /// Unlike <see cref="AnalyticsView"/> (store_manager+, gates the whole controller via
    /// <c>AnalyticsViewOrCapability</c>), this capability only ever widens who can see
    /// purchase-cost/margin figures specifically (<c>MarginAmount</c>/<c>MarginPercent</c> on the
    /// category-breakdown, losses-by-product, and product-trend DTOs, TASK-480/481/482); it never
    /// narrows the network_manager+ default and has no effect on the base analytics view. Checked
    /// via an imperative in-body check, not a policy attribute, because it nulls out two fields
    /// within an otherwise-successful response rather than gating the whole endpoint.
    /// </summary>
    public const string AnalyticsViewMargin = "analytics.view_margin";

    /// <summary>Read integration configs (GetAll/GetByService — secrets stay masked, same as today).</summary>
    public const string IntegrationsView = "integrations.view";

    /// <summary>Create/update/delete integration configs (Upsert/Delete).</summary>
    public const string IntegrationsManage = "integrations.manage";

    // ── Закупка (Purchasing) ─────────────────────────────────────────────

    /// <summary>Run the order-quantity calculation (OrdersController.Calculate).</summary>
    public const string OrdersManage = "orders.manage";

    /// <summary>Read suppliers (GetAll/GetById).</summary>
    public const string SuppliersView = "suppliers.view";

    /// <summary>Create/update/delete suppliers.</summary>
    public const string SuppliersManage = "suppliers.manage";

    /// <summary>Read receipts (GetAll/GetById). Create/UpdateItems/Receive/Cancel stay
    /// role-gated only — write-heavy stock path, deliberately excluded (ADR-020 point 3).</summary>
    public const string ReceiptsView = "receipts.view";

    /// <summary>Read AI order suggestions (GetList/GetById).</summary>
    public const string AiOrdersView = "ai_orders.view";

    /// <summary>Generate/update/accept/reject AI order suggestions.</summary>
    public const string AiOrdersManage = "ai_orders.manage";

    // ── Маркетинг (TASK-406) ─────────────────────────────────────────────

    /// <summary>
    /// Read-only access to the whole MarketingAnalyticsController (RFM dashboard + exports) —
    /// the base floor a "marketing specialist" role below store_manager needs just to reach any
    /// action on the controller at all. Checked via the <c>MarketingAnalyticsViewOrCapability</c>
    /// policy (<see cref="ShelfGuard.Infrastructure.Authorization.AppPolicies"/>), same
    /// "CanViewAnalyticsRoles OR capability" shape as <c>AnalyticsViewOrCapability</c>.
    ///
    /// TASK-414 (security review TASK-412, finding C): added because
    /// <see cref="MarketingAnalyticsExportPii"/> was dead code without this. The controller's
    /// original class-level gate was a bare role-only <c>CanViewAnalytics</c> policy — the exact
    /// same 4-role set (<c>CanViewAnalyticsRoles</c>) that <c>MarketingAnalyticsExportPii</c>'s
    /// own first branch already required, so nobody who lacked one of those 4 roles could ever
    /// reach the controller's action methods to exercise the capability in the first place. This
    /// is precisely the bug class ADR-020 already documented once ("the blocking discovery") —
    /// unlike <c>LegalEntityAuthorization</c>, where the controller's floor (store_manager+) is
    /// strictly LOOSER than the imperative check's own role branch (enterprise_admin+), leaving
    /// room for a capability holder to be admitted, this controller's floor and the check's role
    /// branch were identical, leaving no such room. Adding this capability + widening the
    /// class-level policy to OR it in (mirroring <c>AnalyticsController</c>) is what actually
    /// lets a granted capability holder below store_manager reach the export action at all, so
    /// <see cref="MarketingAnalyticsExportPii"/> can finally do what its own doc comment always
    /// said it did.
    /// </summary>
    public const string MarketingAnalyticsView = "marketing_analytics.view";

    /// <summary>
    /// Unmasks phone/email in marketing-analytics Excel exports (segment / product-buyers /
    /// product-pair-buyers). Default floor is store_manager+ (checked directly, same
    /// "AtLeastStoreManagerRoles OR capability" shape as every other row here) — this
    /// capability only ever WIDENS who can request the unmasked export, e.g. down to a
    /// dedicated marketing specialist role; it never narrows the store_manager+ default. Only
    /// reachable at all by a sub-store_manager role once <see cref="MarketingAnalyticsView"/> is
    /// ALSO granted (see that constant's doc for why). Checked by
    /// <c>MarketingAnalyticsAuthorization.CanExportPii</c>
    /// (backend/ShelfGuard.Infrastructure/Authorization) — an imperative check, same shape as
    /// <c>LegalEntityAuthorization</c>, because the decision depends on a request field (does
    /// the caller ask to unmask?), not the whole action, so it can't be a blanket per-action
    /// policy attribute.
    /// </summary>
    public const string MarketingAnalyticsExportPii = "marketing_analytics.export_pii";

    // ── Застосунок (consumer-app section) ────────────────────────────────

    /// <summary>
    /// Whole "Застосунок" (consumer-app) section: banners, promotions, loyalty settings/tiers,
    /// catalog/design/pages/navigation/features/versions (App Builder) and customer messages.
    /// Default floor is enterprise_admin+ (<c>AtLeastEnterpriseAdminRoles</c>); this capability
    /// only adds an alternate path in for a lower tenant role. Checked via the
    /// <c>ConsumerAppManageOrCapability</c> policy. The "mobile_app" module gate
    /// ([RequireModule]) is independent and unchanged.
    /// </summary>
    public const string ConsumerAppManage = "consumer_app.manage";

    /// <summary>
    /// Every assignable capability key, including the reused
    /// <see cref="TenantUserPermissions.LegalEntitiesManage"/> — the single validation source
    /// for TenantRolesController create/update. No string outside this set may enter
    /// <see cref="Entities.TenantRole.Capabilities"/>.
    /// </summary>
    public static readonly HashSet<string> All =
    [
        LabelsPreview, LabelsTemplatesManage, LabelsPrint, LabelsBulk, LabelsAudit, LabelsPrintersManage, PricingView, PricingManage, ProductionView, ProductionManage, ProductionComplete, ProductionCancel, AiAssistantUse,
        UsersManage, SchedulesManage,
        AnalyticsView, AnalyticsViewMargin, ConsumerAppAnalyticsView, IntegrationsView, IntegrationsManage,
        TenantUserPermissions.LegalEntitiesManage,
        OrdersManage, SuppliersView, SuppliersManage, ReceiptsView,
        AiOrdersView, AiOrdersManage,
        MarketingAnalyticsView, MarketingAnalyticsExportPii,
        ConsumerAppManage,
    ];

    /// <summary>
    /// Capability catalog grouped by specialty + a short Ukrainian label per key — backend is
    /// the source of truth for grouping (ADR-017 §4 pattern), exposed via
    /// GET /api/tenant-roles/capabilities so the frontend never hardcodes the grouping.
    /// </summary>
    public static readonly IReadOnlyList<TenantRoleCapabilityGroup> Groups =
    [
        new("Макети цінників ERP",
        [new(LabelsPreview, "Перегляд тестових шаблонів"),
         new(LabelsTemplatesManage, "Керування шаблонами та призначеннями магазинам"),
         new(LabelsPrint, "Тестові завдання друку (симулятор)"),
         new(LabelsBulk, "Масові тестові завдання (явне надання права)"),
         new(LabelsAudit, "Аудит завдань інших операторів у доступних магазинах (явне право)"),
         new(LabelsPrintersManage, "Керування тестовими профілями принтерів (явне право)")]),
        new("Планові ціни ERP",
        [new(PricingView, "Перегляд планових цін (складські ролі)"),
         new(PricingManage, "Погодження прайсів (керівні ролі)")]),
        new("Виробництво та AI",
        [new(ProductionView, "Перегляд рецептів і виробничих замовлень"),
         new(ProductionManage, "Керування рецептами та запланованими замовленнями"),
         new(ProductionComplete, "Початок і проведення виробництва"),
         new(ProductionCancel, "Скасування непроведених замовлень"),
         new(AiAssistantUse, "Виклик AI-помічника в межах наявних прав на дані")]),
        new("HR",
        [
            new(UsersManage, "Керування користувачами (запросити / редагувати / деактивувати)"),
            new(SchedulesManage, "Керування графіками змін"),
        ]),
        new("Бухгалтер / Фінансист",
        [
            new(AnalyticsView, "Перегляд аналітики"),
            new(ConsumerAppAnalyticsView, "Перегляд аналітики мобільного застосунку"),
            new(AnalyticsViewMargin, "Перегляд маржі/собівартості в аналітиці"),
            new(IntegrationsView, "Перегляд інтеграцій"),
            new(IntegrationsManage, "Керування інтеграціями"),
            new(TenantUserPermissions.LegalEntitiesManage, "Керування юридичними особами"),
        ]),
        new("Закупка",
        [
            new(OrdersManage, "Розрахунок замовлень"),
            new(SuppliersView, "Перегляд постачальників"),
            new(SuppliersManage, "Керування постачальниками"),
            new(ReceiptsView, "Перегляд поставок"),
            new(AiOrdersView, "Перегляд AI-замовлень"),
            new(AiOrdersManage, "Керування AI-замовленнями"),
        ]),
        new("Маркетинг",
        [
            new(MarketingAnalyticsView, "Перегляд маркетингової аналітики (RFM-дашборд, сегменти, експорти)"),
            new(MarketingAnalyticsExportPii, "Вивантаження повних контактів (телефон, email) в експортах маркетингової аналітики"),
        ]),
        new("Застосунок",
        [
            new(ConsumerAppManage, "Керування розділом «Застосунок» (банери, акції, лояльність, конструктор, повідомлення клієнтам)"),
        ]),
    ];
}
