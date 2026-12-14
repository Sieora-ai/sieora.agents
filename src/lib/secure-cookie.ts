export function secureCookie(env: { NODE_ENV?: string; COOKIE_SECURE?: string } = process.env): boolean {
  const flag = env.COOKIE_SECURE?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  return env.NODE_ENV === "production";
}
