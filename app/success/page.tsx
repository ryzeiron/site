import { redirect } from "next/navigation";
import { isStripeSessionId } from "@/lib/stripe-session-id";

type Search = { session_id?: string };

export default async function SuccessAliasPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const { session_id: sessionId } = await searchParams;

  redirect(isStripeSessionId(sessionId) ? `/suivi-commande/${sessionId}` : "/succes");
}
