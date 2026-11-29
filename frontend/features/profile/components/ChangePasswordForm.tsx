"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useChangePassword } from "../hooks/useProfile";
import { Btn } from "@/components/ui/Btn";

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "#0D1117",
  border: "1px solid #374151",
  borderRadius: 8,
  padding: "9px 12px",
  color: "#E8EDF5",
  fontSize: 13,
  outline: "none",
  boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  color: "#9CA3AF",
  fontSize: 12,
  fontWeight: 500,
  marginBottom: 6,
};

interface FieldError {
  current?: string;
  next?: string;
  confirm?: string;
}

export function ChangePasswordForm() {
  const t = useTranslations("Dashboard.profile.changePassword");
  const change = useChangePassword();

  const [current, setCurrent]   = useState("");
  const [next, setNext]         = useState("");
  const [confirm, setConfirm]   = useState("");
  const [errors, setErrors]     = useState<FieldError>({});

  function validate(): boolean {
    const e: FieldError = {};
    if (!current.trim()) e.current = t("currentPasswordError");
    if (next.length < 12) e.next = t("newPasswordMinError");
    else if (!/[a-zA-Zа-яА-ЯіІїЇєЄґҐ]/.test(next) || !/\d/.test(next))
      e.next = t("newPasswordComplexityError");
    if (next !== confirm)  e.confirm = t("confirmMismatchError");
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate() || change.isPending) return;

    try {
      await change.mutateAsync({ currentPassword: current, newPassword: next });
      setCurrent(""); setNext(""); setConfirm("");
      // Backend revokes all refresh sessions on password change — the current
      // access token stays valid ≤15 min, all other devices get logged out.
      toast.success(t("successToastTitle"), {
        description: t("successToastDescription"),
      });
    } catch {
      // API error is rendered below via change.error
    }
  }

  function field(
    label: string,
    value: string,
    onChange: (v: string) => void,
    error?: string,
    placeholder = "",
  ) {
    return (
      <div>
        <label style={labelStyle}>{label}</label>
        <input
          type="password"
          value={value}
          onChange={(e) => { onChange(e.target.value); setErrors((err) => ({ ...err })); }}
          placeholder={placeholder}
          autoComplete="new-password"
          style={{ ...inputStyle, borderColor: error ? "#EF4444" : "#374151" }}
        />
        {error && <p style={{ color: "#EF4444", fontSize: 11, marginTop: 4 }}>{error}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 8 }}>
        {field(t("currentPasswordLabel"), current, setCurrent, errors.current)}
        {field(t("newPasswordLabel"),    next,    setNext,    errors.next,    t("policyHint"))}
        {field(t("confirmPasswordLabel"),   confirm, setConfirm, errors.confirm)}
      </div>

      <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 11, margin: "0 0 20px", lineHeight: 1.5 }}>
        {t("footerHint")}
      </p>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Btn type="submit" disabled={change.isPending}>
          {change.isPending ? t("updatingButton") : t("submitButton")}
        </Btn>
        {change.isError && (
          <span style={{ color: "#F87171", fontSize: 13 }}>
            {change.error.message}
          </span>
        )}
      </div>
    </form>
  );
}
