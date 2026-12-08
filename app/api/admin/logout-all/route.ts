import { NextResponse } from "next/server";
import {
  clearAdminCookie,
  isAdmin,
  revokeAllAdminSessions,
} from "@/lib/admin/auth";

// Deconnecte tous les appareils (y compris celui-ci) en changeant la version
export async function POST() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }

  try {
    await revokeAllAdminSessions();
  } catch {
    return NextResponse.json(
      { error: "Impossible de déconnecter les appareils. Réessaie plus tard." },
      { status: 500 },
    );
  }

  await clearAdminCookie();
  return NextResponse.json({ ok: true });
}
