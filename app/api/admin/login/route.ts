import { NextResponse } from "next/server";
import { isLikelyBotRequest } from "@/lib/public-live-data";
import { checkPassword, setAdminCookie } from "@/lib/admin/auth";
import { discordAdminUrl, sendDiscordNotification } from "@/lib/discord";
import {
  checkRecordedAttempt,
  cleanupOldAttempts,
  getClientIp,
  hasSucceededBefore,
  insertAttempt,
  markAttemptSucceeded,
  retryMinutes,
  tooManyAttemptsResponse,
  type AttemptCheck,
} from "@/lib/rate-limit";

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

// Alerte "limitation inactive" : au plus une toutes les 10 min par instance
const INACTIVE_ALERT_INTERVAL_MS = 10 * 60 * 1000;
let lastInactiveAlertAt = 0;

// Alerte Discord best-effort (n'echoue jamais la requete)
async function alert(
  channel: "errors" | "accounts",
  title: string,
  request: Request,
  ip: string,
  extra: { name: string; value: string; inline?: boolean }[] = [],
) {
  try {
    await sendDiscordNotification(channel, {
      title,
      fields: [
        { name: "IP", value: ip, inline: true },
        {
          name: "Navigateur",
          value: request.headers.get("user-agent") ?? "-",
          inline: false,
        },
        ...extra,
        { name: "Admin", value: discordAdminUrl("/admin/dashboard"), inline: false },
      ],
    });
  } catch {
    // ignore
  }
}

export async function POST(request: Request) {
  const ip = getClientIp(request);

  let password = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  // Refus sans toucher la base : mot de passe vide ou absurde, ou requete
  // qui ne vient pas d'un navigateur (scanners). Le formulaire admin, lui,
  // passe toujours.
  if (!password || password.length > 200) {
    return NextResponse.json({ error: "Mot de passe incorrect." }, { status: 401 });
  }
  if (isLikelyBotRequest(request)) {
    return NextResponse.json({ error: "Requête refusée." }, { status: 403 });
  }

  // La tentative est enregistree comme echec AVANT de verifier le mot de
  // passe, puis comptee (elle incluse) : des requetes paralleles ne peuvent
  // pas depasser la limite. En cas de reussite, la ligne passe a success=true.
  let attemptId: string | null = null;
  let check: AttemptCheck | null = null;
  try {
    attemptId = await insertAttempt("admin_login", ip, false);
    check = await checkRecordedAttempt({
      scope: "admin_login",
      ip,
      attemptId,
      limit: MAX_FAILURES,
      windowMs: WINDOW_MS,
      failuresOnly: true,
      resetOnSuccess: true,
    });
  } catch {
    // Table absente ou base en panne : on ne bloque pas le proprietaire
    check = null;
  }

  if (check?.blocked) {
    return tooManyAttemptsResponse(check.retryAfterSeconds);
  }

  if (!checkPassword(password)) {
    if (!check) {
      // Pas de limitation possible : on previent (sans spammer Discord)
      const now = Date.now();
      if (now - lastInactiveAlertAt >= INACTIVE_ALERT_INTERVAL_MS) {
        lastInactiveAlertAt = now;
        await alert("errors", "Échec de connexion admin", request, ip, [
          {
            name: "Attention",
            value:
              "Limitation inactive (table absente ou base indisponible) : vérifie que drizzle/0021_admin_login_attempts.sql a été exécuté dans Neon.",
          },
        ]);
      }
    } else if (check.count === MAX_FAILURES) {
      const seconds = check.retryAfterSeconds || WINDOW_MS / 1000;
      await alert("errors", "IP bloquée sur la connexion admin", request, ip, [
        { name: "Échecs", value: `${MAX_FAILURES} en 15 min`, inline: true },
        { name: "Blocage", value: `${retryMinutes(seconds)} min`, inline: true },
      ]);
      return tooManyAttemptsResponse(seconds);
    } else if (check.count === 1) {
      await alert("errors", "Échec de connexion admin", request, ip, [
        { name: "Échecs", value: "1re tentative ratée", inline: true },
      ]);
    }

    return NextResponse.json(
      { error: "Mot de passe incorrect." },
      { status: 401 },
    );
  }

  try {
    await setAdminCookie();
  } catch {
    return NextResponse.json(
      { error: "Connexion impossible pour le moment. Réessaie plus tard." },
      { status: 500 },
    );
  }

  // Suivi des connexions (best-effort) : alerte si IP jamais vue
  if (attemptId) {
    let known: boolean | null = null;
    try {
      known = await hasSucceededBefore("admin_login", ip);
    } catch {
      known = null;
    }
    try {
      await markAttemptSucceeded(attemptId);
      await cleanupOldAttempts();
      if (known === false) {
        await alert("accounts", "Connexion admin depuis une nouvelle IP", request, ip);
      }
    } catch {
      // ignore
    }
  }

  return NextResponse.json({ ok: true });
}
