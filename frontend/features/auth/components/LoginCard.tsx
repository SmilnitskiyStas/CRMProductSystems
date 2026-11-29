"use client";

import { Suspense } from "react";
import { useTranslations } from "next-intl";
import { AuthLogo } from "./AuthLogo";
import { LoginForm } from "./LoginForm";
import { SessionExpiredNotice } from "./SessionExpiredNotice";

/**
 * Visual chrome for `/login` (logo, tagline, card, footer). Split out of
 * `app/(auth)/login/page.tsx` (i18n Block 1, TASK-376) because that page needs to stay a
 * Server Component to keep its `export const metadata` — Next.js doesn't allow `metadata`
 * exports in a "use client" file, and the tagline text below needs `useTranslations`.
 */
export function LoginCard({ demoEmail }: { demoEmail?: string }) {
  const t = useTranslations("Dashboard.auth");

  return (
    <div
      style={{
        width: "100%",
        maxWidth: 400,
        padding: "0 16px",
      }}
    >
      {/* Card */}
      <div
        style={{
          background: "#161B27",
          border: "1px solid #2A3347",
          borderRadius: 6,
          padding: "36px 32px",
        }}
      >
        {/* Logo */}
        <div style={{ marginBottom: 28, textAlign: "center" }}>
          <AuthLogo />
          <p
            style={{
              marginTop: 6,
              fontSize: 12,
              color: "#8A94A8",
              fontFamily: '"Inter", sans-serif',
            }}
          >
            {t("tagline")}
          </p>
        </div>

        {/* Divider */}
        <div style={{ borderTop: "1px solid #2A3347", marginBottom: 24 }} />

        {/* useSearchParams requires a Suspense boundary in a server-rendered page */}
        <Suspense fallback={null}>
          <SessionExpiredNotice />
        </Suspense>

        {demoEmail && (
          <div className="mb-4 rounded border border-blue-400/30 bg-blue-400/10 p-3 text-sm text-blue-100">
            <p>{t("localDemoAccount", { email: demoEmail })}</p>
            <a className="mt-1 inline-block underline" href="http://localhost:3002/login">
              {t("localDemoBusinessLogin")}
            </a>
          </div>
        )}
        <LoginForm defaultEmail={demoEmail} />
      </div>

      {/* Footer */}
      <p
        style={{
          marginTop: 20,
          textAlign: "center",
          fontSize: 11,
          color: "#8A94A840",
          fontFamily: '"Inter", sans-serif',
        }}
      >
        ShelfGuard v1.0 · B2B SaaS
      </p>
    </div>
  );
}
