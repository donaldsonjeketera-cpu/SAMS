export const SAMS_BRAND = {
  shortName: 'SAMS',
  fullName: 'SMART ATTENDANCE & SOCIAL MANAGEMENT PLATFORM',
  tagline: 'CONNECT. COMMUNICATE. TRACK. MANAGE.',
  subTagline: 'A smarter way to run schools and workplaces.',
  mobileTagline: 'Scan. Record. Monitor. Manage.',
  assets: {
    fullLogo: '/brand/sams-logo.png',
    appIcon: '/brand/sams-app-icon.png',
    shieldMark: '/brand/sams-shield-mark.png',
    appleTouchIcon: '/apple-touch-icon.png',
  },
  colors: {
    midnightNavy: '#101828',
    electricBlue: '#356DF3',
    cyan: '#22C7E8',
    white: '#FFFFFF',
    bgGrey: '#F5F7FB',
    successGreen: '#16A36A',
    warningAmber: '#F5A623',
    errorRed: '#E5484D',
  },
} as const;

export function buildSamsEmailHtml(params: {
  recipientName: string;
  heading: string;
  message: string;
  orgName?: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F5F7FB;font-family:'DM Sans',Arial,sans-serif;color:#101828;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
      <tr>
        <td style="background:#101828;padding:20px 28px;border-bottom:3px solid #356DF3;">
          <strong style="color:#FFFFFF;font-size:20px;letter-spacing:0.06em;">${SAMS_BRAND.shortName}</strong>
          <div style="color:#22C7E8;font-size:10px;letter-spacing:0.12em;margin-top:2px;">${SAMS_BRAND.fullName}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          <p style="margin:0 0 8px;font-size:13px;color:#64748B;">Hello ${esc(params.recipientName)},</p>
          <h2 style="margin:0 0 12px;font-size:20px;color:#101828;">${esc(params.heading)}</h2>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">${esc(params.message)}</p>
          ${
            params.ctaLabel && params.ctaUrl
              ? `<a href="${esc(params.ctaUrl)}" style="display:inline-block;padding:12px 20px;background:#356DF3;color:#FFFFFF;text-decoration:none;border-radius:10px;font-size:13px;font-weight:600;">${esc(params.ctaLabel)}</a>`
              : ''
          }
          ${params.orgName ? `<p style="margin:24px 0 0;font-size:12px;color:#64748B;">Workspace: ${esc(params.orgName)}</p>` : ''}
        </td>
      </tr>
      <tr>
        <td style="background:#F5F7FB;padding:14px 28px;font-size:10px;color:#64748B;text-align:center;border-top:1px solid #E2E8F0;">
          ${SAMS_BRAND.tagline}
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
