// Store de Apartados: la interfaz que usan rutas y servicios.
// Hay dos implementaciones con el mismo contrato:
//   - Memoria (createMemoryStore, este archivo): dev local sin base.
//     Se pierde al reiniciar, igual que antes.
//   - Prisma + Supabase/Postgres (store-prisma.ts): producción, cuando
//     DATABASE_URL está configurado. Los datos sobreviven a reinicios.
// La interfaz es ASÍNCRONA en ambas: la de Prisma habla con la base por
// red y la de memoria resuelve promesas al instante, así las rutas no
// distinguen qué store hay detrás (todo con await).
// Los servicios solo usan esta interfaz: nunca tocan Prisma directo.
export type AppointmentStatus = "hold" | "confirmed" | "released" | "cancelled";

export type AgendaVisibility = "public" | "private";

export interface BusinessRecord {
  id: string;
  slug: string;
  name: string;
  agendaVisibility: AgendaVisibility;
  // Horario de servicio (issue #47): rango único para todos los días,
  // en minutos desde medianoche hora de Ciudad de México, y tamaño del
  // periodo en que se ofrecen las citas. Defaults históricos:
  // 600 (10:00), 1080 (18:00), periodos de 60 min. La lógica de
  // periodos vive en services/schedule.ts.
  openMinutes: number;
  closeMinutes: number;
  slotMinutes: number;
  // Dueño del negocio (id interno de User). null = sin dueño todavía:
  // la barbería demo nace sin dueño en el seed de memoria y se reclama
  // en el primer login del googleSub configurado en DEMO_OWNER_GOOGLE_SUB
  // (Fase 3, services/demo-owner.ts). Mientras no tenga dueño, sus
  // endpoints protegidos dan 403 para todo el mundo.
  // En Prisma (store-prisma.ts) ownerId es NOT NULL desde la Fase 3:
  // el seed de base crea la demo solo cuando ya existe su dueño.
  ownerId: string | null;
  calendarId: string | null;
  googleAccessToken: string | null;
  // Refresh token CIFRADO en reposo (AES-256-GCM, formato "v1:..." — ver
  // services/token-crypto.ts). Nunca en claro, nunca en logs ni en
  // respuestas. Antes de usarlo hay que descifrarlo.
  googleRefreshToken: string | null;
}

// Auth Fase 1 — espejo de los modelos User/Session de Prisma.
// La sesión guarda solo el SHA-256 del token; el token en claro solo
// existe en la cookie httpOnly del navegador.
export interface UserRecord {
  id: string;
  googleSub: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  // Teléfono del cliente (lealtad v1): se pide tras el primer login.
  phone: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  lastUsedAt: string;
  userAgent: string | null;
  createdAt: string;
}

export interface ServiceRecord {
  id: string;
  businessId: string;
  name: string;
  // Descripción corta para el cliente; vacía = no se muestra.
  description: string;
  durationMin: number;
  depositAmount: number; // MXN; 0 = sin anticipo
}

export interface AppointmentRecord {
  id: string;
  businessId: string;
  serviceId: string;
  startAt: string;
  endAt: string;
  status: AppointmentStatus;
  depositAmount: number;
  // Referencia numérica para Pey: hasta 7 dígitos, única por cita.
  // Pey rechaza el UUID (400 "Numeric reference must be up to 7 dígitos").
  numRef: string;
  googleEventId: string | null;
  peyQrId: string | null;
  transactionId: string | null;
  customerName: string;
  customerPhone: string;
  // Lealtad v1 / citas reclamables: cuenta del cliente dueño de la cita
  // (id interno de User): null = cita sin cuenta (flujo manual por
  // WhatsApp o reserva anónima). Se vincula con POST
  // /appointments/:id/claim o al pagar con sesión.
  customerUserId: string | null;
  // MXN descontados por recompensa en esta cita (lo pone POST /payments;
  // el webhook lo usa para registrar la redemption al confirmar).
  discountAmount: number | null;
  // Campaña que dio ese descuento (también lo pone POST /payments).
  // null = sin descuento, cita anterior a las campañas por servicio, o
  // la campaña se borró después (en Prisma la FK es SET NULL).
  loyaltyCampaignId: string | null;
  expiresAt: string;
  createdAt: string;
}

// Cuenta de pagos del negocio en Pey (CoDi). Una por negocio.
// La CLABE completa NUNCA se guarda en Apartados: se manda una vez a
// Pey y solo se conservan el id de Pey + los últimos 4 dígitos.
// Solo las cuentas ACTIVE pueden recibir pagos (el QR se crea con su
// bankAccountId); PENDING/PROCESSING = en validación con Banxico.
export type PeyBankAccountStatus = "PENDING" | "PROCESSING" | "ACTIVE" | "ERROR";

export interface PeyBankAccountRecord {
  id: string;
  businessId: string;
  peyBankAccountId: string; // ULID que devuelve Pey: el bankAccountId del QR
  alias: string;
  status: PeyBankAccountStatus;
  holderName: string;
  clabeLast4: string; // últimos 4 dígitos de la CLABE, solo para mostrar
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

// Fidelidad — campaña asignada a uno o varios servicios. Un negocio
// puede tener varias a la vez, todas con la misma prioridad.
// rewardType solo es "deposit_percent": % de descuento sobre el
// anticipo tras N visitas confirmadas de los servicios asignados.
export interface LoyaltyCampaignRecord {
  id: string;
  businessId: string;
  name: string;
  visitsRequired: number;
  rewardType: string;
  rewardPercent: number | null;
  active: boolean;
  // Servicios asignados (ids del mismo negocio). Puede quedar vacío si
  // se borran todos sus servicios: entonces no aplica a nada hasta que
  // el dueño le asigne otro.
  serviceIds: string[];
  createdAt: string;
  updatedAt: string;
}

// Fidelidad — una fila por recompensa usada (auditoría mínima y
// reinicio del progreso de esa campaña: las visitas se cuentan desde
// su última redemption).
export interface LoyaltyRedemptionRecord {
  id: string;
  campaignId: string;
  customerUserId: string;
  appointmentId: string;
  rewardType: string;
  amountDiscounted: number; // MXN que se descontó del anticipo
  createdAt: string;
}

export interface AppointmentStore {
  getBusinessBySlug(slug: string): Promise<BusinessRecord | undefined>;
  getBusiness(id: string): Promise<BusinessRecord | undefined>;
  saveBusiness(b: BusinessRecord): Promise<void>;
  // Borra el negocio y todo lo suyo: servicios, citas (+ sus pagos),
  // cuenta de Google y cuenta de pagos. Sin migración: el borrado es en
  // código (las relaciones no tienen onDelete: Cascade salvo la cuenta
  // de pagos). La web lo ofrece en la zona de peligro de /negocio/[slug].
  // Los eventos de Google de las citas los borra antes el endpoint
  // DELETE (best effort); este método solo toca la base de datos.
  deleteBusiness(id: string): Promise<void>;
  // Cuenta de pagos Pey (CoDi): una por negocio. saveBankAccount hace
  // upsert por businessId (re-registrar reemplaza la cuenta anterior).
  getBankAccount(businessId: string): Promise<PeyBankAccountRecord | undefined>;
  saveBankAccount(a: Omit<PeyBankAccountRecord, "id" | "createdAt" | "updatedAt"> & { id?: string }): Promise<PeyBankAccountRecord>;
  // Auth Fase 2: crear negocio (con ownerId de la sesión) y servicios.
  createBusiness(b: Omit<BusinessRecord, "id"> & { id?: string }): Promise<BusinessRecord>;
  createService(s: Omit<ServiceRecord, "id"> & { id?: string }): Promise<ServiceRecord>;
  listBusinessesByOwner(ownerId: string): Promise<BusinessRecord[]>;
  getService(id: string): Promise<ServiceRecord | undefined>;
  listServices(businessId: string): Promise<ServiceRecord[]>;
  // Editar un servicio (edición completa o parcial: la rápida manda
  // solo nombre y descripción, y quitar el anticipo habilita un
  // servicio deshabilitado por no poder cobrarlo, services/deposit.ts).
  updateService(
    id: string,
    patch: Partial<
      Pick<ServiceRecord, "name" | "description" | "durationMin" | "depositAmount">
    >,
  ): Promise<ServiceRecord | undefined>;
  // Borra el servicio y sus citas (con sus pagos y redenciones). Los
  // eventos de Google de esas citas los borra antes el endpoint
  // DELETE (best effort), igual que al borrar el negocio.
  deleteService(id: string): Promise<void>;
  createAppointment(a: Omit<AppointmentRecord, "id" | "createdAt" | "numRef" | "loyaltyCampaignId"> & { id?: string; numRef?: string; loyaltyCampaignId?: string | null }): Promise<AppointmentRecord>;
  getAppointment(id: string): Promise<AppointmentRecord | undefined>;
  getAppointmentByNumRef(numRef: string): Promise<AppointmentRecord | undefined>;
  updateAppointment(id: string, patch: Partial<AppointmentRecord>): Promise<AppointmentRecord | undefined>;
  listExpiredHolds(now: Date): Promise<AppointmentRecord[]>;
  // Citas de un negocio (para el respaldo anti-doble-reserva sin Google:
  // createHold y /availability revisan solapes en base de datos cuando
  // no hay freeBusy que consultar).
  listAppointmentsByBusiness(businessId: string): Promise<AppointmentRecord[]>;
  // Auth Fase 1: upsert por googleSub (la identidad es el sub, no el email).
  // `created` distingue la cuenta recién creada en este login de una que
  // ya existía: solo la primera pasa por onboarding (issue #51).
  upsertUserByGoogleSub(
    u: Omit<UserRecord, "id" | "createdAt" | "updatedAt" | "phone">,
  ): Promise<{ user: UserRecord; created: boolean }>;
  getUserById(id: string): Promise<UserRecord | undefined>;
  // Lealtad v1: completar el perfil del cliente tras el primer login
  // (nombre y teléfono). El teléfono nunca se pisa en el upsert de Google.
  updateUser(id: string, patch: Partial<Pick<UserRecord, "name" | "phone">>): Promise<UserRecord | undefined>;
  // Fidelidad: varias campañas por negocio, cada una asignada a uno o
  // varios servicios. listCampaigns va en orden de creación.
  listCampaigns(businessId: string): Promise<LoyaltyCampaignRecord[]>;
  getCampaignById(id: string): Promise<LoyaltyCampaignRecord | undefined>;
  createCampaign(c: Omit<LoyaltyCampaignRecord, "id" | "createdAt" | "updatedAt"> & { id?: string }): Promise<LoyaltyCampaignRecord>;
  updateCampaign(
    id: string,
    patch: Partial<
      Pick<LoyaltyCampaignRecord, "name" | "visitsRequired" | "rewardType" | "rewardPercent" | "active" | "serviceIds">
    >,
  ): Promise<LoyaltyCampaignRecord | undefined>;
  // Borra la campaña, sus redemptions y sus asignaciones a servicios.
  // Las citas conservan su discountAmount; su loyaltyCampaignId queda
  // en null (en Prisma lo hace la FK SET NULL).
  deleteCampaign(id: string): Promise<void>;
  // Citas de un cliente (historial y progreso de lealtad). businessId
  // opcional: sin él, todas sus citas.
  listAppointmentsByCustomer(customerUserId: string, businessId?: string): Promise<AppointmentRecord[]>;
  // Recompensas usadas por un cliente (para derivar el progreso).
  listRedemptions(customerUserId: string, businessId?: string): Promise<LoyaltyRedemptionRecord[]>;
  getRedemptionByAppointmentId(appointmentId: string): Promise<LoyaltyRedemptionRecord | undefined>;
  createRedemption(r: Omit<LoyaltyRedemptionRecord, "id" | "createdAt"> & { id?: string }): Promise<LoyaltyRedemptionRecord>;
  createSession(s: Omit<SessionRecord, "id" | "createdAt">): Promise<SessionRecord>;
  getSessionByTokenHash(tokenHash: string): Promise<SessionRecord | undefined>;
  updateSession(id: string, patch: Partial<SessionRecord>): Promise<SessionRecord | undefined>;
  deleteSession(id: string): Promise<void>;
  deleteSessionsByUserId(userId: string): Promise<void>;
}

export function createMemoryStore(): AppointmentStore {
  const businesses = new Map<string, BusinessRecord>();
  const services = new Map<string, ServiceRecord>();
  const appointments = new Map<string, AppointmentRecord>();
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  // Cuenta de pagos Pey por negocio (1:1, clave = businessId).
  const bankAccounts = new Map<string, PeyBankAccountRecord>();
  // Fidelidad: campañas por id (varias por negocio) y recompensas
  // usadas por id.
  const campaigns = new Map<string, LoyaltyCampaignRecord>();
  const redemptions = new Map<string, LoyaltyRedemptionRecord>();
  // Pey exige numRef numérico de hasta 7 dígitos: secuencial por cita.
  let nextNumRef = 1000000;

  // Negocio demo por defecto: barbería, anticipo $50 (decisión por defecto
  // del sábado 21 nov; se cambia con una palabra). Nace sin dueño y se
  // reclama en el login del googleSub de DEMO_OWNER_GOOGLE_SUB (Fase 3,
  // services/demo-owner.ts): el seed no puede asignar dueño porque el id
  // interno del usuario solo existe después de su primer login.
  const business: BusinessRecord = {
    id: "biz-barberia-demo",
    slug: "barberia-demo",
    name: "Barbería Demo",
    agendaVisibility: "public",
    // Horario histórico de la demo: 10:00–18:00, periodos de 60 min.
    openMinutes: 600,
    closeMinutes: 1080,
    slotMinutes: 60,
    ownerId: null,
    calendarId: process.env.GOOGLE_TEST_CALENDAR_ID ?? null,
    googleAccessToken: process.env.GOOGLE_TEST_ACCESS_TOKEN ?? null,
    googleRefreshToken: null,
  };
  businesses.set(business.id, business);
  const service: ServiceRecord = {
    id: "svc-corte-barba",
    businessId: business.id,
    name: "Corte + barba",
    description: "",
    durationMin: 60,
    depositAmount: Number(process.env.DEMO_DEPOSIT_MXN ?? 50),
  };
  services.set(service.id, service);
  // Campaña demo: 10% de descuento en el anticipo tras 3 visitas
  // confirmadas, asignada al servicio demo. En Prisma la crea el seed.
  const demoCampaign: LoyaltyCampaignRecord = {
    id: "cmp-barberia-demo",
    businessId: business.id,
    name: "Campaña de fidelidad",
    visitsRequired: 3,
    rewardType: "deposit_percent",
    rewardPercent: 10,
    active: true,
    serviceIds: [service.id],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  campaigns.set(demoCampaign.id, demoCampaign);

  return {
    getBusinessBySlug: async (slug) =>
      [...businesses.values()].find((b) => b.slug === slug),
    getBusiness: async (id) => businesses.get(id),
    saveBusiness: async (b) => {
      businesses.set(b.id, b);
    },
    deleteBusiness: async (id) => {
      // Hijos primero: citas del negocio, servicios del negocio, cuenta
      // de pagos. La cuenta de Google vive dentro del BusinessRecord en
      // memoria, así que muere con el negocio. (En Prisma, los pagos
      // viven en su propia tabla y se borran ahí; aquí no hay mapa de
      // pagos: los datos del pago viven en la cita.)
      for (const a of [...appointments.values()]) {
        if (a.businessId === id) appointments.delete(a.id);
      }
      for (const s of [...services.values()]) {
        if (s.businessId === id) services.delete(s.id);
      }
      bankAccounts.delete(id);
      // Campañas del negocio y sus redenciones.
      for (const campaign of [...campaigns.values()]) {
        if (campaign.businessId !== id) continue;
        for (const r of [...redemptions.values()]) {
          if (r.campaignId === campaign.id) redemptions.delete(r.id);
        }
        campaigns.delete(campaign.id);
      }
      businesses.delete(id);
    },
    getBankAccount: async (businessId) => bankAccounts.get(businessId),
    saveBankAccount: async (a) => {
      const now = new Date().toISOString();
      const existing = bankAccounts.get(a.businessId);
      const rec: PeyBankAccountRecord = {
        ...a,
        id: a.id ?? existing?.id ?? crypto.randomUUID(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      bankAccounts.set(a.businessId, rec);
      return rec;
    },
    createBusiness: async (b) => {
      const rec: BusinessRecord = { ...b, id: b.id ?? crypto.randomUUID() };
      businesses.set(rec.id, rec);
      return rec;
    },
    createService: async (s) => {
      const rec: ServiceRecord = { ...s, id: s.id ?? crypto.randomUUID() };
      services.set(rec.id, rec);
      return rec;
    },
    listBusinessesByOwner: async (ownerId) =>
      [...businesses.values()].filter((b) => b.ownerId === ownerId),
    upsertUserByGoogleSub: async (u) => {
      const now = new Date().toISOString();
      const existing = [...users.values()].find((x) => x.googleSub === u.googleSub);
      if (existing) {
        // El email puede cambiar en Google; el sub no. Se actualiza el
        // perfil, nunca se crea un segundo usuario. El teléfono NO se
        // pisa: lo pone el cliente tras el primer login (lealtad v1).
        const next = { ...existing, email: u.email, name: u.name, avatarUrl: u.avatarUrl, updatedAt: now };
        users.set(next.id, next);
        return { user: next, created: false };
      }
      const rec: UserRecord = { ...u, phone: null, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
      users.set(rec.id, rec);
      return { user: rec, created: true };
    },
    getUserById: async (id) => users.get(id),
    updateUser: async (id, patch) => {
      const rec = users.get(id);
      if (!rec) return undefined;
      const next = { ...rec, ...patch, updatedAt: new Date().toISOString() };
      users.set(id, next);
      return next;
    },
    listCampaigns: async (businessId) =>
      [...campaigns.values()]
        .filter((c) => c.businessId === businessId)
        .sort(
          (a, b) =>
            a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
        ),
    getCampaignById: async (id) => campaigns.get(id),
    createCampaign: async (c) => {
      const now = new Date().toISOString();
      const rec: LoyaltyCampaignRecord = {
        ...c,
        serviceIds: [...c.serviceIds],
        id: c.id ?? crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      };
      campaigns.set(rec.id, rec);
      return rec;
    },
    updateCampaign: async (id, patch) => {
      const existing = campaigns.get(id);
      if (!existing) return undefined;
      const rec: LoyaltyCampaignRecord = {
        ...existing,
        ...patch,
        ...(patch.serviceIds ? { serviceIds: [...patch.serviceIds] } : {}),
        updatedAt: new Date().toISOString(),
      };
      campaigns.set(id, rec);
      return rec;
    },
    deleteCampaign: async (id) => {
      for (const r of [...redemptions.values()]) {
        if (r.campaignId === id) redemptions.delete(r.id);
      }
      // Las citas conservan el descuento histórico, sin campaña.
      for (const a of appointments.values()) {
        if (a.loyaltyCampaignId === id) a.loyaltyCampaignId = null;
      }
      campaigns.delete(id);
    },
    listAppointmentsByCustomer: async (customerUserId, businessId) =>
      [...appointments.values()]
        .filter((a) => a.customerUserId === customerUserId && (!businessId || a.businessId === businessId))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    listRedemptions: async (customerUserId, businessId) => {
      const list = [...redemptions.values()].filter((r) => r.customerUserId === customerUserId);
      if (!businessId) return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      // La redención no guarda businessId: se filtra por su campaña.
      return list
        .filter((r) => {
          const campaign = campaigns.get(r.campaignId);
          return campaign?.businessId === businessId;
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    getRedemptionByAppointmentId: async (appointmentId) =>
      [...redemptions.values()].find((r) => r.appointmentId === appointmentId),
    createRedemption: async (r) => {
      const rec: LoyaltyRedemptionRecord = {
        ...r,
        id: r.id ?? crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      };
      redemptions.set(rec.id, rec);
      return rec;
    },
    createSession: async (s) => {
      const rec: SessionRecord = { ...s, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      sessions.set(rec.id, rec);
      return rec;
    },
    getSessionByTokenHash: async (tokenHash) =>
      [...sessions.values()].find((s) => s.tokenHash === tokenHash),
    updateSession: async (id, patch) => {
      const rec = sessions.get(id);
      if (!rec) return undefined;
      const next = { ...rec, ...patch };
      sessions.set(id, next);
      return next;
    },
    deleteSession: async (id) => {
      sessions.delete(id);
    },
    deleteSessionsByUserId: async (userId) => {
      for (const s of [...sessions.values()]) {
        if (s.userId === userId) sessions.delete(s.id);
      }
    },
    getService: async (id) => services.get(id),
    listServices: async (businessId) =>
      [...services.values()].filter((s) => s.businessId === businessId),
    updateService: async (id, patch) => {
      const existing = services.get(id);
      if (!existing) return undefined;
      const updated = { ...existing, ...patch };
      services.set(id, updated);
      return updated;
    },
    deleteService: async (id) => {
      // Hijos primero: las citas del servicio y las redenciones de
      // esas citas. En memoria los datos del pago viven en la cita.
      const deletedAppointmentIds = new Set<string>();
      for (const a of [...appointments.values()]) {
        if (a.serviceId === id) {
          appointments.delete(a.id);
          deletedAppointmentIds.add(a.id);
        }
      }
      for (const r of [...redemptions.values()]) {
        if (deletedAppointmentIds.has(r.appointmentId)) redemptions.delete(r.id);
      }
      // La asignación campaña↔servicio se borra con el servicio (en
      // Prisma es la cascada de LoyaltyCampaignService). Una campaña
      // puede quedar sin servicios: deja de aplicar hasta reasignarla.
      for (const campaign of campaigns.values()) {
        campaign.serviceIds = campaign.serviceIds.filter((s) => s !== id);
      }
      services.delete(id);
    },
    createAppointment: async (a) => {
      const rec: AppointmentRecord = {
        ...a,
        customerUserId: a.customerUserId ?? null,
        loyaltyCampaignId: a.loyaltyCampaignId ?? null,
        id: a.id ?? crypto.randomUUID(),
        numRef: a.numRef ?? String(++nextNumRef),
        createdAt: new Date().toISOString(),
      };
      appointments.set(rec.id, rec);
      return rec;
    },
    getAppointment: async (id) => appointments.get(id),
    getAppointmentByNumRef: async (numRef) =>
      [...appointments.values()].find((a) => a.numRef === numRef),
    updateAppointment: async (id, patch) => {
      const rec = appointments.get(id);
      if (!rec) return undefined;
      const next = { ...rec, ...patch };
      appointments.set(id, next);
      return next;
    },
    listExpiredHolds: async (now) =>
      [...appointments.values()].filter(
        (a) => a.status === "hold" && new Date(a.expiresAt) <= now,
      ),
    listAppointmentsByBusiness: async (businessId) =>
      [...appointments.values()].filter((a) => a.businessId === businessId),
  };
}
