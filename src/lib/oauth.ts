// Client de l'API OAuth (consentement + appareils) du service d'auth.
// Module volontairement sans dépendance (ni React, ni alias "@/") pour pouvoir
// être testé avec le runner natif de Node (`npm test`).

export type ConsentInfo = {
    client_id: string;
    client_name: string;
    scope: string;
    scope_labels: string[];
    redirect_host: string;
    user: { user_id: string; pseudo: string };
};

export type Device = {
    family_id: string;
    client_id: string;
    client_name: string;
    device_name: string | null;
    created_at: string;
    last_used_at: string;
};

export type ApiErrorKind =
    | "unauthorized" // 401 : pas de session
    | "wrong_user" // 403 : la session n'est pas celle qui a lancé la demande
    | "invalid_request" // 400 : demande expirée / invalide
    | "not_found" // 404
    | "network" // fetch a échoué
    | "server"; // autre statut inattendu

export type ApiResult<T> = { ok: true; data: T } | { ok: false; kind: ApiErrorKind; status?: number };

export type OAuthApi = {
    getConsent(request: string): Promise<ApiResult<ConsentInfo>>;
    postConsent(request: string, approve: boolean): Promise<ApiResult<{ redirect_to: string }>>;
    listDevices(): Promise<ApiResult<Device[]>>;
    revokeDevice(familyId: string): Promise<ApiResult<Record<string, never>>>;
};

type FetchFn = typeof fetch;

function errorKind(status: number, body: unknown): ApiErrorKind {
    if (status === 401) return "unauthorized";
    if (status === 404) return "not_found";
    const code = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
    if (status === 403) return code === "wrong_user" ? "wrong_user" : "server";
    if (status === 400) return code === "invalid_request" || code === undefined ? "invalid_request" : "server";
    return "server";
}

export function createOAuthApi(getApiUrl: () => string, fetchFn: FetchFn = (...args) => fetch(...args)): OAuthApi {
    // Un seul essai de refresh sur 401 (même convention que authFetch dans api.ts),
    // la requête n'est rejouée que si le refresh a réussi.
    async function request(path: string, init?: RequestInit): Promise<Response> {
        const url = `${getApiUrl()}${path}`;
        const opts: RequestInit = { ...init, credentials: "include" };
        const res = await fetchFn(url, opts);
        if (res.status !== 401) return res;
        const refreshed = await fetchFn(`${getApiUrl()}/refresh`, { credentials: "include", method: "POST" }).catch(() => null);
        if (!refreshed || !refreshed.ok) return res;
        return fetchFn(url, opts);
    }

    async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
        let res: Response;
        try {
            res = await request(path, init);
        } catch {
            return { ok: false, kind: "network" };
        }
        let body: unknown = null;
        try {
            body = await res.json();
        } catch {
            // corps vide ou non JSON
        }
        if (!res.ok) return { ok: false, kind: errorKind(res.status, body), status: res.status };
        return { ok: true, data: body as T };
    }

    return {
        getConsent: (request) => call<ConsentInfo>(`/oauth/consent?request=${request}`),
        postConsent: (request, approve) =>
            call<{ redirect_to: string }>("/oauth/consent", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ request, approve }),
            }),
        listDevices: async () => {
            const res = await call<{ devices: Device[] }>("/oauth/devices");
            return res.ok ? { ok: true, data: res.data?.devices ?? [] } : res;
        },
        revokeDevice: (familyId) =>
            call<Record<string, never>>(`/oauth/devices/${encodeURIComponent(familyId)}`, { method: "DELETE" }),
    };
}

/** URL de /login qui ramène sur `target` (URL absolue) après connexion. */
export function loginUrl(target: string, options: { embedded?: boolean } = {}): string {
    const embedded = options.embedded ? `&${EMBEDDED_PARAM}=${EMBEDDED_VALUE}` : "";
    return `/login?redirect=${encodeURIComponent(target)}${embedded}`;
}

/**
 * Mode "embedded" : la page est affichée dans une session d'authentification de l'app
 * (ASWebAuthenticationSession, Custom Tab…). Il est demandé explicitement via `?display=embedded`
 * (ajouté par le backend / l'app), jamais deviné via le User-Agent.
 */
export const EMBEDDED_PARAM = "display";
export const EMBEDDED_VALUE = "embedded";

export function isEmbedded(params: { get(name: string): string | null }): boolean {
    return params.get(EMBEDDED_PARAM) === EMBEDDED_VALUE;
}

/** Garde anti double soumission : une seule exécution à la fois. */
export function createSingleFlight() {
    let running = false;
    return async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
        if (running) return undefined;
        running = true;
        try {
            return await fn();
        } finally {
            running = false;
        }
    };
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 365 * 24 * 3600],
    ["month", 30 * 24 * 3600],
    ["week", 7 * 24 * 3600],
    ["day", 24 * 3600],
    ["hour", 3600],
    ["minute", 60],
];

/** « il y a 3 jours », « à l'instant »… */
export function formatRelative(iso: string, now: Date = new Date()): string {
    const then = new Date(iso);
    if (Number.isNaN(then.getTime())) return "date inconnue";
    const diff = Math.round((then.getTime() - now.getTime()) / 1000);
    const abs = Math.abs(diff);
    if (abs < 60) return "à l'instant";
    const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
    for (const [unit, seconds] of UNITS) {
        if (abs >= seconds) return rtf.format(Math.trunc(diff / seconds), unit);
    }
    return "à l'instant";
}

/** « 12 novembre 2026 » */
export function formatDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "date inconnue";
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(d);
}
