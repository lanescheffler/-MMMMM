export type CaptchaVerifier = (token: string | undefined, ip: string) => Promise<boolean>;

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const VERIFY_TIMEOUT_MS = 5_000;

/** `hostname`, when set, must match the site the widget was solved on, so tokens solved elsewhere are rejected. */
export function turnstileVerifier(secret: string, hostname = ""): CaptchaVerifier {
  return async (token, ip) => {
    if (!token) return false;
    try {
      const res = await fetch(TURNSTILE_VERIFY_URL, {
        method: "POST",
        body: new URLSearchParams({ secret, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { success?: boolean; hostname?: string };
      return data.success === true && (!hostname || data.hostname === hostname);
    } catch {
      return false;
    }
  };
}

export const captchaDisabled: CaptchaVerifier = async () => true;
