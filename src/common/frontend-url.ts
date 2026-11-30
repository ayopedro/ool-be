/** The website address (FRONTEND_URL), without a trailing slash. Used for links in emails, feeds and payments. */
export function frontendUrl() {
  return (process.env.FRONTEND_URL?.trim() ?? '').replace(/\/+$/, '');
}
