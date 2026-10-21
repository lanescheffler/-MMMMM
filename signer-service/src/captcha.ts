export type CaptchaVerifier = (token: string | undefined, ip: string) => Promise<boolean>;

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function turnstileVerifier(secret: string): CaptchaVerifier {
  return async (token, ip) => {
    if (!token) return false;
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  };
}

export const captchaDisabled: CaptchaVerifier = async () => true;
