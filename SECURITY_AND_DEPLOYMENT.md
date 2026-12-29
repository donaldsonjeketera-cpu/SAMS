# SAMS – Security, Branding & Deployment Guide

**SAMS – Smart Attendance Management System**  
*SECURE ACCESS. SMART ATTENDANCE. COMPLETE CONTROL.*

---

## 1. Official Brand Assets

All brand files are centralized under `/public/brand/` and `/public/`:

- `/public/brand/sams-logo.png` — Official full vertical SAMS logo (light headers, sign-in, PDF documents).
- `/public/brand/sams-app-icon.png` — Official square mobile app icon.
- `/public/brand/sams-shield-mark.png` — Compact shield emblem for dark midnight navy (`#101828`) sidebars.
- `/public/brand/android-96x96.png`, `/public/brand/android-144x144.png` — Android launcher icons.
- `/public/pwa-192x192.png`, `/public/pwa-512x512.png`, `/public/pwa-maskable-512x512.png` — PWA icons (maskable icon includes safe-zone padding on `#101828`).
- `/public/apple-touch-icon.png` — iOS Safari home-screen icon (`180×180`).
- `/public/favicon.ico`, `/public/favicon-32x32.png`, `/public/favicon-16x16.png` — Browser favicons.
- `/public/manifest.webmanifest` — Web App Manifest.
- `/public/sw.js` — Lightweight offline shell & brand asset service worker.

> Replacing any master file under `/public/brand/` updates the platform branding globally across headers, sign-in, sidebars, PDF reports, ID card backs, and PWA icons.

---

## 2. Environment Variables (`.env.example`)

Configure secrets exclusively on the server (never commit secrets or expose them in client `VITE_` variables):

- `SUPER_ADMIN_EMAIL` — Deployment-time bootstrap email assigned the immutable `super_admin` role on first sign-in. No default passwords are hardcoded.
- `SAMS_ENCRYPTION_KEY` — 32+ byte secret (or 64-character hex string) used for AES-256-GCM encryption of stored TOTP MFA secrets and encrypted database backups.
- `WHATSAPP_API_URL`, `WHATSAPP_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` — Optional WhatsApp Business Cloud API credentials for external OTP delivery.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` — Optional Twilio SMS credentials for external OTP delivery.

Until WhatsApp/Twilio credentials are set, the platform honestly reports those channels as `unconfigured_provider` rather than faking delivery. **Authenticator App MFA (RFC 6238 TOTP) + scrypt-hashed recovery codes work immediately end-to-end with zero external API keys.**

---

## 3. 7-Level Role Hierarchy (RBAC)

1. `super_admin` — Platform Owner (immutable; cannot be demoted, suspended, or modified by lower roles).
2. `org_owner` — Organisation Owner (isolated to assigned tenant).
3. `admin` — School / HR Administrator.
4. `hr_management` — Principal / Manager.
5. `teacher_supervisor` — Teacher / Work Supervisor (scoped to assigned class/department + dedicated mobile workspace).
6. `receptionist` — Attendance Officer (scanning & desk operations).
7. `member` — Student / Employee.

All endpoints enforce role and tenant checks server-side. Cross-organisation data access is blocked for all non-Super-Admin users.

---

## 4. Security Safeguards

- **Iframe-Safe OWASP Headers**: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and production `HSTS`. `X-Frame-Options` is intentionally omitted to support embedded preview environments.
- **Sliding-Window Rate Limiting**: Applied globally across `/api` with stricter throttling on `/api/mfa/*` and `/api/otp/*`.
- **MFA & Single-Use OTP**: RFC 6238 TOTP secrets encrypted with AES-256-GCM; recovery codes and external OTPs hashed with `scrypt` and compared with `crypto.timingSafeEqual`.
- **Device & Session Tracking**: Every authenticated request resolves a device fingerprint in `user_sessions`, logs unrecognized devices to `security_events`, and immediately rejects revoked sessions (`401`).
- **Dual-Approval Governance**: Critical actions (`create_super_admin`, `delete_organization`, `disable_mfa`, `restore_backup`, `transfer_ownership`) require two distinct administrators before completion.
- **Automated Verification**: Run `npx tsx tests/security.test.ts` to verify encryption, scrypt, TOTP, RBAC hierarchy, immutable Super Admin protection, and tenant isolation.

---

## 5. Encrypted Backups

Super Admins and Organisation Owners can export an encrypted backup from **Super Admin → Encrypted Backup** (`GET /api/platform/backup-encrypted`). Output format is JSON:

```json
{
  "format": "SAMS-ENC-V1",
  "algorithm": "AES-256-GCM",
  "ciphertext": "<iv_hex>.<auth_tag_hex>.<payload_hex>"
}
```

Always configure a persistent `SAMS_ENCRYPTION_KEY` in production before exporting backups so snapshots remain decryptable across server restarts.
