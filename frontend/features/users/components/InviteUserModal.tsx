"use client";

import { useEffect, useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useInviteUser } from "../hooks/useUsers";
import { getRoleLabel, ROLE_KEYS } from "@/features/profile/types";
import { ROLE_RANK, isLocationScopedRole } from "../types";
import { LocationsMultiSelectDropdown } from "./LocationsMultiSelectDropdown";
import { Btn } from "@/components/ui/Btn";
import { useLegalEntities } from "@/features/legal-entities/hooks/useLegalEntities";
import { useLocations } from "@/features/locations/hooks/useLocations";
import { useTenantRoles } from "@/features/tenant-roles/hooks/useTenantRoles";
import { useMe } from "@/features/auth/hooks/useAuth";
import { hasRole, AT_LEAST_ENTERPRISE_ADMIN } from "@/lib/roles";
import { Modal } from "@/components/ui/Modal";
import { inputStyle, labelStyle } from "@/components/ui/fieldStyles";

/**
 * Preferred default role when the inviter's rank allows it (TASK-392c) — keeps the previous
 * default (store_manager was INVITE_ROLES[0]) instead of always defaulting to the highest
 * rank the inviter happens to hold, which would be a poor/risky default for e.g.
 * enterprise_admin. Falls back to whatever IS invitable when it isn't (e.g. a rank-0
 * capability-only inviter, who can only ever invite "staff").
 */
const PREFERRED_DEFAULT_ROLE = "store_manager";

interface Props {
  onClose: () => void;
}

export function InviteUserModal({ onClose }: Props) {
  const t = useTranslations("Dashboard.users.inviteModal");
  const tRoles = useTranslations("Dashboard.roles");
  const tAuth = useTranslations("Dashboard.auth");
  const passwordId = useId();
  const invite = useInviteUser();
  const { data: legalEntities } = useLegalEntities();
  const activeLegalEntities = (legalEntities ?? []).filter((e) => e.isActive);
  const { data: locations } = useLocations();
  const activeLocations = (locations ?? []).filter((l) => l.isActive);

  const { data: me } = useMe();
  const canManageTenantRole = hasRole(me?.role, AT_LEAST_ENTERPRISE_ADMIN);
  const { data: tenantRoles, isLoading: tenantRolesLoading } = useTenantRoles(false, canManageTenantRole);
  const activeTenantRoles = tenantRoles ?? [];

  // Dynamic, rank-filtered invite role list (TASK-392c) — replaces the previous hardcoded
  // INVITE_ROLES array, which silently capped every inviter at "store_manager and below"
  // no matter their own rank (an enterprise_admin could never invite another enterprise_admin
  // or a network_manager from this modal). Mirrors the backend's own gate exactly
  // (UserService.InviteAsync: requestedRank > actingRank is rejected, so "<=" is allowed).
  // "provider" is excluded — it has no tenant context and is never a role you invite a
  // teammate into.
  const myRank = ROLE_RANK[me?.role ?? ""] ?? 0;
  const invitableRoles = ROLE_KEYS.filter((r) => r !== "provider" && (ROLE_RANK[r] ?? 0) <= myRank);

  const [email,        setEmail]        = useState("");
  const [fullName,     setFullName]     = useState("");
  const [role,         setRole]         = useState<string>(
    invitableRoles.includes(PREFERRED_DEFAULT_ROLE) ? PREFERRED_DEFAULT_ROLE : invitableRoles[0] ?? "staff",
  );
  const [roleTouched,  setRoleTouched]  = useState(false);
  const [password,     setPassword]     = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [legalEntityId, setLegalEntityId] = useState("");
  const [tenantRoleId, setTenantRoleId]  = useState("");
  const [territoryIds, setTerritoryIds]   = useState<string[]>([]);
  const [territorySeeded, setTerritorySeeded] = useState(false);
  const [errors,       setErrors]       = useState<Record<string, string>>({});
  const passwordToggleLabel = tAuth(showPassword ? "hidePassword" : "showPassword");

  // Pre-select the inviter's own store as a sensible starting default (TASK-397 — product
  // owner explicitly wants no more silent/hidden assignment, but a helpful default is fine)
  // once `me` resolves; the admin can freely add/remove from there. Seeded exactly once —
  // same `initialized`-style guard as UserLocationsEditor — so it never clobbers an
  // in-progress edit on an unrelated re-render, and independent of which role is currently
  // picked (switching roles back and forth must not reset the admin's choices).
  useEffect(() => {
    if (!territorySeeded && me) {
      setTerritoryIds(me.storeId ? [me.storeId] : []);
      setTerritorySeeded(true);
    }
  }, [me, territorySeeded]);

  function toggleTerritory(id: string) {
    setTerritoryIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function validate() {
    const e: Record<string, string> = {};
    if (!email.trim() || !email.includes("@")) e.email    = t("emailInvalidError");
    if (!fullName.trim())                       e.fullName = t("fullNameRequiredError");
    if (password.length < 8)                    e.password = t("passwordMinError");
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate() || invite.isPending) return;

    invite.mutate({
      email: email.trim().toLowerCase(),
      fullName: fullName.trim(),
      role,
      password,
      legalEntityId: legalEntityId || null,
      locationIds: canManageTenantRole && isLocationScopedRole(role) ? territoryIds : undefined,
      tenantRoleId: canManageTenantRole && tenantRoleId ? tenantRoleId : undefined,
    }, { onSuccess: onClose });
  }

  return (
    <Modal title={t("modalTitle")} onClose={onClose} width={480}>
      <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 12, margin: "-14px 0 16px" }}>{t("modalSubtitle")}</p>

        {/* Form */}
        <form onSubmit={handleSubmit}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Full name */}
            <div>
              <label style={labelStyle}>{t("fullNameLabel")}</label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t("fullNamePlaceholder")}
                disabled={invite.isPending}
                style={{ ...inputStyle, borderColor: errors.fullName ? "#EF4444" : "#374151" }}
              />
              {errors.fullName && (
                <p style={{ color: "#EF4444", fontSize: 11, marginTop: 4 }}>{errors.fullName}</p>
              )}
            </div>

            {/* Email */}
            <div>
              <label style={labelStyle}>{t("emailLabel")}</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("emailPlaceholder")}
                disabled={invite.isPending}
                style={{ ...inputStyle, borderColor: errors.email ? "#EF4444" : "#374151" }}
              />
              {errors.email && (
                <p style={{ color: "#EF4444", fontSize: 11, marginTop: 4 }}>{errors.email}</p>
              )}
            </div>

            {/* Role */}
            <div>
              <label style={labelStyle}>{t("roleLabel")}</label>
              <select
                value={role}
                onChange={(e) => { setRole(e.target.value); setRoleTouched(true); }}
                disabled={invite.isPending}
                style={{
                  ...inputStyle,
                  appearance: "none",
                  cursor: "pointer",
                }}
              >
                {invitableRoles.map((r) => (
                  <option key={r} value={r} style={{ background: "#0D1117" }}>
                    {getRoleLabel(tRoles, r)}
                  </option>
                ))}
              </select>
            </div>

            {canManageTenantRole && isLocationScopedRole(role) && (
              <div>
                <label style={labelStyle}>{t("territoryLabel")}</label>
                {activeLocations.length === 0 ? (
                  <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 11 }}>{t("territoryEmptyHint")}</p>
                ) : (
                  <LocationsMultiSelectDropdown
                    locations={activeLocations}
                    selectedIds={territoryIds}
                    onToggle={toggleTerritory}
                    summaryLabel={t("territorySelectedCount", { count: territoryIds.length })}
                    placeholderLabel={t("territoryPlaceholder")}
                    doneLabel={t("territoryDoneButton")}
                    disabled={invite.isPending}
                  />
                )}
                <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, marginTop: 4 }}>
                  {t("territoryHint")}
                </p>
              </div>
            )}

            {canManageTenantRole && (
              <div>
                <label style={labelStyle}>{t("tenantRoleLabel")}</label>
                <select
                  value={tenantRoleId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setTenantRoleId(next);
                    // Nudge the base role to the "no default access" tier when a template
                    // is picked and the admin hasn't touched Role themselves — the two
                    // fields stay independent either way (ADR-020), this only sets a more
                    // sensible starting point for the common "template-only" hire.
                    if (next && !roleTouched) setRole("staff");
                  }}
                  disabled={tenantRolesLoading || invite.isPending}
                  style={{ ...inputStyle, appearance: "none", cursor: "pointer" }}
                >
                  <option value="" style={{ background: "#0D1117" }}>{t("tenantRoleNoneOption")}</option>
                  {activeTenantRoles.map((tr) => (
                    <option key={tr.id} value={tr.id} style={{ background: "#0D1117" }}>
                      {tr.name}
                    </option>
                  ))}
                </select>
                <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, marginTop: 4 }}>
                  {t("tenantRoleHint")}
                </p>
                {!tenantRolesLoading && activeTenantRoles.length === 0 && (
                  <p style={{ color: "#374151", fontSize: 11, marginTop: 4 }}>
                    {t("tenantRoleNoneAvailable")}
                  </p>
                )}
              </div>
            )}

            {/* Legal entity */}
            <div>
              <label style={labelStyle}>{t("legalEntityLabel")}</label>
              <select
                value={legalEntityId}
                onChange={(e) => setLegalEntityId(e.target.value)}
                disabled={invite.isPending}
                style={{ ...inputStyle, appearance: "none", cursor: "pointer" }}
              >
                <option value="" style={{ background: "#0D1117" }}>{t("legalEntityNoneOption")}</option>
                {activeLegalEntities.map((entity) => (
                  <option key={entity.id} value={entity.id} style={{ background: "#0D1117" }}>
                    {entity.legalName}
                  </option>
                ))}
              </select>
            </div>

            {/* Temporary password */}
            <div>
              <label htmlFor={passwordId} style={labelStyle}>{t("passwordLabel")}</label>
              <div className="relative">
                <input
                  id={passwordId}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("passwordPlaceholder")}
                  autoComplete="new-password"
                  disabled={invite.isPending}
                  style={{ ...inputStyle, paddingRight: 40, borderColor: errors.password ? "#EF4444" : "#374151" }}
                />
                <button
                  type="button"
                  aria-label={passwordToggleLabel}
                  aria-controls={passwordId}
                  title={passwordToggleLabel}
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded border border-border bg-card text-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                </button>
              </div>
              {errors.password && (
                <p style={{ color: "#EF4444", fontSize: 11, marginTop: 4 }}>{errors.password}</p>
              )}
            </div>
          </div>

          {/* Actions */}
          <div style={{ display: "flex", gap: 10, marginTop: 22 }}>
            <Btn
              type="submit"
              disabled={invite.isPending}
              style={{ flex: 1, justifyContent: "center" }}
            >
              {invite.isPending ? t("creatingButton") : t("submitButton")}
            </Btn>
            <Btn type="button" variant="ghost" onClick={onClose} disabled={invite.isPending}>
              {t("cancelButton")}
            </Btn>
          </div>

          {invite.isError && (
            <p style={{ color: "#F87171", fontSize: 12, marginTop: 10 }}>
              {(invite.error as Error)?.message ?? t("createErrorFallback")}
            </p>
          )}
        </form>
    </Modal>
  );
}
