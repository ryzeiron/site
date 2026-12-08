import { NextResponse } from "next/server";
import { checkPassword, setAdminCookie } from "@/lib/admin/auth";
import { discordAdminUrl, sendDiscordNotification } from "@/lib/discord";
import {
  cleanupOldAttempts,
  getClientIp,
  getRateLimitStatus,
  hasSucceededBefore,
  recordAttempt,
  retryMinutes,
  tooManyAttemptsResponse,
  type RateLimitStatus,
} from "@/lib/rate-limit";

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

async function getStatus(ip: string): Promise<RateLimitStatus> {
  try {
    return await getRateLimitStatus({
      scope: "admin_login",
      ip,
      limit: MAX_FAILURES,
      windowMs: WINDOW_MS,
      failuresOnly: true,
      resetOnSuccess: true,
    });
  } catch {
    // Base en panne : on ne bloque pas le proprietaire
    return { available: false, count: 0, blocked: false, retryAfterSeconds: 0 };
  }
}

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
  const status = await getStatus(ip);

  if (status.blocked) {
    return tooManyAttemptsResponse(status.retryAfterSeconds);
  }

  let password = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  if (!checkPassword(password)) {
    let recorded = false;
    try {
      recorded = await recordAttempt("admin_login", ip, false);
    } catch {
      recorded = false;
    }

    if (!recorded) {
      // Table absente ou base en panne : pas de blocage, mais on previent
      await alert("errors", "Échec de connexion admin", request, ip, [
        {
          name: "Attention",
          value:
            "Limitation inactive : exécute drizzle/0021_admin_login_attempts.sql dans Neon.",
        },
      ]);
    } else {
      const failures = status.count + 1;
      if (failures >= MAX_FAILURES) {
        const after = await getStatus(ip);
        const seconds = after.blocked ? after.retryAfterSeconds : WINDOW_MS / 1000;
        await alert("errors", "IP bloquée sur la connexion admin", request, ip, [
          { name: "Échecs", value: `${failures} en 15 min`, inline: true },
          { name: "Blocage", value: `${retryMinutes(seconds)} min`, inline: true },
        ]);
        return tooManyAttemptsResponse(seconds);
      }
      if (failures === 1) {
        await alert("errors", "Échec de connexion admin", request, ip, [
          { name: "Échecs", value: "1re tentative ratée", inline: true },
        ]);
      }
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
  if (status.available) {
    try {
      const known = await hasSucceededBefore("admin_login", ip);
      await recordAttempt("admin_login", ip, true);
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
