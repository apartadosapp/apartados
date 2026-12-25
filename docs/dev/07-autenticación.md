---
title: Autenticación
description: Login con Google para dueños y clientes, sesiones opacas, permisos y límites actuales.
---

# Autenticación

## Principios

- Solo Google: no hay contraseñas propias ni magic links.
- El login pide solo `openid`, `email` y `profile`.
- Conectar Google Calendar es un flujo OAuth separado, con scopes de
  calendario, y solo lo hace el dueño del negocio.
- No hay un rol fijo en `User`: una misma persona puede ser dueña de un
  negocio y cliente en otro. Ser dueño se deriva de tener negocios.
- La web oculta o muestra pantallas según la sesión, pero la autorización
  real siempre se verifica en la API.

## Flujo de login

`GET /auth/google` inicia el flujo. Acepta:

- `returnTo`: ruta interna segura a la que volver después de entrar.
- `mode=client`: entra como cliente; sin este parámetro, el destino por
  defecto es el de dueño.

El `state` de OAuth va firmado con HMAC, tiene vencimiento corto, es de un
solo uso y debe coincidir con la cookie `httpOnly` `oauth_state`. Esto
protege contra CSRF y contra destinos de retorno manipulados.

En `GET /auth/google/callback` la API valida el state, intercambia el
código con Google, crea o actualiza el `User` por su `googleSub` único y
crea una sesión. Sin `returnTo`, un cliente va a `/cliente`; un dueño sin
negocios va al onboarding y uno con negocios al dashboard.

## Sesiones opacas

No se usa JWT. La API genera un token aleatorio de 256 bits, guarda solo su
hash SHA-256 en `Session` y entrega el token en la cookie `httpOnly`
`apartados_session`.

- Vida deslizante de 30 días.
- Máximo absoluto de 90 días desde el login.
- Rotación del token al renovar, reemitiendo la cookie.
- En producción la cookie usa `SameSite=None; Secure` porque web y API
  viven en dominios distintos; en local usa atributos compatibles con
  `localhost`.
- `POST /auth/logout` borra la sesión y limpia la cookie.

Guardar solo el hash evita que una filtración de la base entregue sesiones
utilizables directamente.

## Endpoints y permisos

| Endpoint | Uso |
| --- | --- |
| `GET /auth/google` | Iniciar login de dueño o cliente |
| `GET /auth/google/callback` | Completar login y crear sesión |
| `GET /auth/me` | Usuario, negocios y estados resumidos de la sesión |
| `PATCH /auth/me` | Completar o actualizar nombre y teléfono |
| `POST /auth/logout` | Cerrar sesión |

`requireAuth` exige una sesión válida. `requireBusinessOwner` además exige
que el negocio del slug pertenezca al usuario; se usa junto con
`requireAuth`, en ese orden. Un negocio ajeno responde como no autorizado
sin exponer sus datos de gestión.

Las mutaciones desde navegador también validan el origen permitido cuando
aplica, como defensa adicional junto con CORS con credenciales.

## Datos guardados

`User` guarda `googleSub`, nombre, email y teléfono opcional del cliente.
No se guarda contraseña. El negocio no ve el email de sus clientes.

La conexión de calendario vive aparte en `GoogleAccount`; su refresh token
se cifra en reposo. Ver [Google Calendar](04-google-calendar.md).

## Variables relacionadas

- `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`: cliente OAuth.
- `AUTH_GOOGLE_REDIRECT_URI`: callback de login.
- `GOOGLE_REDIRECT_URI`: callback de calendario.
- `OAUTH_STATE_SECRET`: firma del state; distinto por entorno.
- `WEB_URL`: destino web tras OAuth.
- `CORS_ORIGINS`: orígenes web permitidos con credenciales.
- `GOOGLE_TOKEN_ENCRYPTION_KEY`: cifra refresh tokens de calendario; no
  debe cambiar una vez fijada en un entorno.

Los valores reales viven fuera del repo.

## Límite actual: consentimiento en Testing

La pantalla de consentimiento de Google sigue en modo Testing. Eso limita
el login a usuarios de prueba y hace que los refresh tokens de calendario
caduquen a los 7 días. Publicarla es un paso pendiente antes de abrir el
acceso general; mientras tanto, el dueño puede reconectar el calendario
cuando Apartados se lo pida.
