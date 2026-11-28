function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char]!,
  );
}

function emailLayout(content: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>RCCG Oasis of Life</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f3f6f8;color:#182230;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f6f8;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e3e9ee;border-radius:12px;">
            <tr>
              <td style="padding:24px 32px;background-color:#17324d;border-radius:12px 12px 0 0;">
                <p style="margin:0;color:#ffffff;font-size:18px;font-weight:bold;letter-spacing:0.2px;">OOL</p>
                <p style="margin:4px 0 0;color:#dbe8f2;font-size:13px;line-height:20px;">RCCG Oasis of Life</p>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;font-size:16px;line-height:26px;color:#263544;">
                ${content}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;border-top:1px solid #e8edf1;color:#667482;font-size:12px;line-height:18px;">
                RCCG Oasis of Life
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function authenticationEmailHtml(
  isVerification: boolean,
  code: string,
): string {
  const purpose = isVerification ? 'verification' : 'password reset';
  const heading = isVerification ? 'Verify your email' : 'Reset your password';
  return emailLayout(`
    <h1 style="margin:0 0 20px;color:#17324d;font-size:24px;line-height:32px;">${heading}</h1>
    <p style="margin:0 0 20px;">Your ${purpose} code is:</p>
    <p style="margin:0 0 20px;padding:16px;text-align:center;background-color:#f3f6f8;border:1px solid #e3e9ee;border-radius:8px;color:#17324d;font-size:30px;font-weight:bold;letter-spacing:8px;line-height:36px;">${escapeHtml(code)}</p>
    <p style="margin:0;">It expires 10 minutes after it was generated.</p>
  `);
}

export function newsletterConfirmationEmailHtml(link: string): string {
  return emailLayout(`
    <h1 style="margin:0 0 20px;color:#17324d;font-size:24px;line-height:32px;">Confirm your newsletter subscription</h1>
    <p style="margin:0 0 24px;">Confirm your newsletter subscription within 24 hours:</p>
    <p style="margin:0 0 24px;">
      <a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background-color:#176b68;border-radius:6px;color:#ffffff;font-weight:bold;line-height:24px;text-decoration:none;">Confirm subscription</a>
    </p>
    <p style="margin:0;">If you did not request this, ignore this email.</p>
  `);
}

export function newsletterCampaignEmailHtml(
  content: string,
  unsubscribeLink: string,
): string {
  return emailLayout(`
    <div style="font-size:16px;line-height:26px;color:#263544;">${content}</div>
    <p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #e8edf1;font-size:13px;line-height:20px;">
      <a href="${escapeHtml(unsubscribeLink)}" style="color:#176b68;text-decoration:underline;">Unsubscribe</a>
    </p>
  `);
}
