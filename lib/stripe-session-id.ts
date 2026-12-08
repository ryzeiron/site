// Identifiant de session Stripe Checkout (cs_live_... / cs_test_...).
// Sert a refuser tout de suite les adresses inventees par les robots, sans
// appeler Stripe ni la base.
const STRIPE_SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

export function isStripeSessionId(value: string | null | undefined): value is string {
  return typeof value === "string" && STRIPE_SESSION_RE.test(value);
}
