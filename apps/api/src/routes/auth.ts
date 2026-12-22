// Auth Fase 1 — "Entrar con Google" (diseño docs/auth-design.md §6-§7).
// Solo el dueño del negocio se autentica; el cliente final NO tiene login.
// Scopes de login: SOLO openid email profile (nada de calendario aquí;
// eso es Fase 2, con su propio flujo y redirect).
// Sesión opaca en DB + cookie httpOnly, sin JWT (ver services/session.ts).
import { OAuth2Client } from "google-auth-library";
import { googleOAuthBaseUrl, timedFetch } from "@apartados/google-calendar";
import { updateProfileSchema } from "@apartados/shared";
import type { FastifyInstance } from "fastify";
import type { AppointmentStore } from "../store";
import { isOriginAllowed, requireAuth } from "../middleware/auth";
import {
  clearSessionCookieHeader,
  createSession,
  sessionCookieHeader,
  SESSION_TTL_MS,
} from "../services/session";
import { claimDemoBusiness } from "../services/demo-owner";
import { disabledServicesForBusiness } from "../services/deposit";
import { resolveLoginTarget } from "../services/login-target";
import {
  clearOAuthStateCookieHeader,
  createOAuthState,
  isSafeReturnTo,
  oauthStateCookieHeader,
  OAUTH_STATE_COOKIE,
  verifyOAuthState,
} from "../services/oauth-state";
import { parseCookies } from "../services/session";

const LOGIN_SCOPES = ["openid", "email", "profile"];

// Rate limit mínimo anti-abuso en el login (diseño §8): 10 intentos por
// IP cada 10 minutos, en memoria. No es anti-ataque serio; basta para el demo.
const loginAttempts = new Map<string, number[]>();
function loginRateLimited(ip: string): boolean {
  const now = Date.now();
  const windowStart = now - 10 * 60 * 1000;
  const attempts = (loginAttempts.get(ip) ?? []).filter((t) => t > windowStart);
  attempts.push(now);
  loginAttempts.set(ip, attempts);
  return attempts.length > 10;
}

function authConfig() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri:
      process.env.AUTH_GOOGLE_REDIRECT_URI ?? "http://localhost:3001/auth/google/callback",
    webUrl: process.env.WEB_URL ?? "http://localhost:3000",
  };
}

export function authRoutes(app: FastifyInstance, store: AppointmentStore) {
  // GET /auth/google?returnTo=/negocio/barberia-demo&mode=client — redirige a Google.
  // mode=client: el que entra es un cliente (lealtad v1); sin mode es dueño.
  app.get("/auth/google", async (req, reply) => {
    const config = authConfig();
    if (!config.clientId || !config.clientSecret) {
      return reply.status(500).send({ error: "GOOGLE_CLIENT_ID/SECRET no configurados" });
    }
    if (loginRateLimited(req.ip)) {
      return reply.status(429).send({ error: "Demasiados intentos, prueba en unos minutos" });
    }
    const { returnTo, mode } = req.query as { returnTo?: string; mode?: string };
    // "" = sin preferencia: el callback elige el destino (primer negocio o /).
    const safeReturnTo = isSafeReturnTo(returnTo) ? returnTo : "";
    let state: string;
    try {
      state = createOAuthState(safeReturnTo, mode === "client" ? "client" : "owner").state;
    } catch {
      return reply.status(500).send({ error: "OAUTH_STATE_SECRET no configurado" });
    }
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: LOGIN_SCOPES.join(" "),
      prompt: "select_account", // el dueño puede tener cuenta personal y de negocio
      state,
    });
    reply.header("Set-Cookie", oauthStateCookieHeader(state));
    return reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  // GET /auth/google/callback?code=...&state=... — crea la sesión y vuelve a la web.
  app.get("/auth/google/callback", async (req, reply) => {
    const config = authConfig();
    const { code, state } = req.query as { code?: string; state?: string };
    if (!code || !state) {
      return reply.status(400).send({ error: "code y state requeridos" });
    }
    if (loginRateLimited(req.ip)) {
      return reply.status(429).send({ error: "Demasiados intentos, prueba en unos minutos" });
    }
    const payload = verifyOAuthState(state);
    const cookies = parseCookies(req.headers.cookie);
    // State inválido o distinto de la cookie → posible CSRF. Se limpia la
    // cookie y se vuelve al login sin dar detalles al navegador.
    if (!payload || cookies[OAUTH_STATE_COOKIE] !== state) {
      reply.header("Set-Cookie", clearOAuthStateCookieHeader());
      return reply.redirect(`${config.webUrl}/login?error=state`);
    }
    // Un solo uso: la cookie se limpia aquí, en todos los caminos.
    const clearState = clearOAuthStateCookieHeader();

    // Intercambio code → tokens (id_token incluido por el scope openid).
    // Con timeout acotado (ver packages/google-calendar/src/timeout.ts):
    // sin él, un Google colgado deja colgado el callback de login.
    let tokenRes: Response;
    try {
      tokenRes = await timedFetch(
        `${googleOAuthBaseUrl()}/token`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: config.redirectUri,
            grant_type: "authorization_code",
          }),
        },
        "OAuth",
      );
    } catch (err) {
      req.log.error({ err }, "Google token exchange failed");
      reply.header("Set-Cookie", clearState);
      return reply.redirect(`${config.webUrl}/login?error=google`);
    }
    if (!tokenRes.ok) {
      req.log.error({ status: tokenRes.status }, "Google token exchange failed");
      reply.header("Set-Cookie", clearState);
      return reply.redirect(`${config.webUrl}/login?error=google`);
    }
    const tokens = (await tokenRes.json()) as { id_token?: string };
    if (!tokens.id_token) {
      reply.header("Set-Cookie", clearState);
      return reply.redirect(`${config.webUrl}/login?error=google`);
    }
    // Verificación del id_token: firma contra JWKS de Google, iss, aud y exp.
    let sub: string;
    let email: string;
    let name: string | null;
    let avatarUrl: string | null;
    try {
      const client = new OAuth2Client();
      const ticket = await client.verifyIdToken({
        idToken: tokens.id_token,
        audience: config.clientId,
      });
      const p = ticket.getPayload();
      if (!p?.sub || !p.email) throw new Error("id_token sin sub/email");
      sub = p.sub;
      email = p.email;
      name = p.name ?? null;
      avatarUrl = p.picture ?? null;
    } catch (err) {
      req.log.error({ err }, "id_token verification failed");
      reply.header("Set-Cookie", clearState);
      return reply.redirect(`${config.webUrl}/login?error=google`);
    }

    const { user, created: accountCreated } = await store.upsertUserByGoogleSub({
      googleSub: sub,
      email,
      name,
      avatarUrl,
    });
    // Fase 3: si este es el googleSub configurado como dueño de la demo
    // (DEMO_OWNER_GOOGLE_SUB), la barbería se le asigna aquí. Idempotente
    // y en cada login, así sobrevive a reinicios del store en memoria.
    if (await claimDemoBusiness(store, sub, user.id)) {
      req.log.info({ userId: user.id }, "barberia-demo reclamada por su dueño");
    }
    const { token } = await createSession(store, user.id, req.headers["user-agent"] ?? null);
    const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
    // Sin destino pedido: onboarding solo si la cuenta se acaba de
    // crear en este login y no tiene negocio. Si ya existía, va al
    // dashboard aunque no haya hecho onboarding; ahí se le pide crear
    // su primer negocio. Lealtad v1: un cliente sin returnTo va a su
    // tarjeta (/cliente), no al onboarding.
    const businessCount =
      payload.mode === "owner" && payload.returnTo === ""
        ? (await store.listBusinessesByOwner(user.id)).length
        : 0;
    const target = resolveLoginTarget({
      returnTo: payload.returnTo,
      mode: payload.mode,
      accountCreated,
      businessCount,
    });
    reply.header("Set-Cookie", [clearState, sessionCookieHeader(token, maxAgeSeconds)]);
    return reply.redirect(`${config.webUrl}${target}`);
  });

  // GET /auth/me — quién soy + mis negocios. 401 sin sesión.
  app.get("/auth/me", { preHandler: requireAuth(store) }, async (req) => {
    const user = req.user!;
    const businesses = await Promise.all(
      (await store.listBusinessesByOwner(user.id)).map(async (b) => {
        // Estado de la cuenta de pagos (CoDi): "none" = sin conectar,
        // "pending" = en validación con Banxico, "active" = recibe el
        // anticipo directo, "error" = registro rechazado. Un servicio
        // con anticipo sin cuenta activa queda deshabilitado
        // (services/deposit.ts): disabledServices trae cada uno con su
        // razón para que el dashboard alerte al dueño sin otro fetch.
        const bankAccount = await store.getBankAccount(b.id);
        const paymentAccountStatus = !bankAccount
          ? "none"
          : bankAccount.status === "ACTIVE"
            ? "active"
            : bankAccount.status === "ERROR"
              ? "error"
              : "pending";
        return {
          id: b.id,
          slug: b.slug,
          name: b.name,
          agendaVisibility: b.agendaVisibility,
          calendarConnected: !!b.googleAccessToken && !!b.calendarId,
          paymentAccountStatus,
          disabledServices: (
            await disabledServicesForBusiness(store, b.id)
          ).map(({ service, reasonCode, ownerReason }) => ({
            id: service.id,
            name: service.name,
            depositAmount: service.depositAmount,
            reasonCode,
            reason: ownerReason,
          })),
        };
      }),
    );
    return {
      // googleSub solo lo ve el propio dueño de la sesión: es su
      // identificador estable de Google y lo necesita para ponerlo en
      // DEMO_OWNER_GOOGLE_SUB (Fase 3). Nunca va en endpoints públicos.
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        // Teléfono del cliente (lealtad v1): la web lo usa para prellenar
        // la reserva y para saber si falta completar el perfil.
        phone: user.phone,
        googleSub: user.googleSub,
      },
      businesses,
    };
  });

  // PATCH /auth/me — completar el perfil (lealtad v1): nombre y teléfono
  // del cliente tras el primer login. Sin foto ni más datos.
  app.patch("/auth/me", { preHandler: requireAuth(store) }, async (req, reply) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    // Segunda barrera anti-CSRF además de SameSite (como las demás
    // mutaciones autenticadas).
    if (!isOriginAllowed(req)) {
      return reply.status(403).send({ error: "Origen no permitido" });
    }
    const updated = await store.updateUser(req.user!.id, parsed.data);
    if (!updated) return reply.status(404).send({ error: "Usuario no encontrado" });
    return {
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        avatarUrl: updated.avatarUrl,
        phone: updated.phone,
      },
    };
  });

  // POST /auth/logout — borra la sesión y limpia la cookie.
  app.post("/auth/logout", { preHandler: requireAuth(store) }, async (req, reply) => {
    if (req.session) await store.deleteSession(req.session.id);
    reply.header("Set-Cookie", clearSessionCookieHeader());
    return { ok: true };
  });
}
