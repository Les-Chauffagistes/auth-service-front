// Tests du client OAuth : `npm test` (runner natif node:test, aucune dépendance).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createOAuthApi, createSingleFlight, formatDate, formatRelative, isEmbedded, loginUrl } from "./oauth.ts";

type Call = { url: string; init?: RequestInit };

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function mockApi(handler: (call: Call) => Response | Promise<Response>) {
    const calls: Call[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return handler({ url, init });
    }) as unknown as typeof fetch;
    return { api: createOAuthApi(() => "https://api.test", fetchFn), calls };
}

const CONSENT = {
    client_id: "chauffagistes-relay",
    client_name: "Relais Chauffagistes",
    scope: "relay:settings",
    scope_labels: ["Lire et modifier les réglages de vos mineurs"],
    redirect_host: "127.0.0.1:53682",
    user: { user_id: "42", pseudo: "alice" },
};

describe("consentement", () => {
    it("charge la demande avec les cookies et le JWT tel quel", async () => {
        const { api, calls } = mockApi(() => json(200, CONSENT));
        const res = await api.getConsent("aaa.bbb.ccc");
        assert.deepEqual(res, { ok: true, data: CONSENT });
        assert.equal(calls[0].url, "https://api.test/oauth/consent?request=aaa.bbb.ccc");
        assert.equal(calls[0].init?.credentials, "include");
    });

    it("autorise : POST JSON approve=true et renvoie redirect_to", async () => {
        const { api, calls } = mockApi(() => json(200, { redirect_to: "http://127.0.0.1:53682/callback?code=x" }));
        const res = await api.postConsent("jwt", true);
        assert.deepEqual(res, { ok: true, data: { redirect_to: "http://127.0.0.1:53682/callback?code=x" } });
        assert.equal(calls[0].init?.method, "POST");
        assert.equal((calls[0].init?.headers as Record<string, string>)["Content-Type"], "application/json");
        assert.deepEqual(JSON.parse(calls[0].init?.body as string), { request: "jwt", approve: true });
        assert.equal(calls[0].init?.credentials, "include");
    });

    it("refuse : approve=false", async () => {
        const { api, calls } = mockApi(() => json(200, { redirect_to: "myapp://cb?error=access_denied" }));
        const res = await api.postConsent("jwt", false);
        assert.equal(res.ok, true);
        assert.deepEqual(JSON.parse(calls[0].init?.body as string), { request: "jwt", approve: false });
    });

    it("401 sans refresh possible -> unauthorized", async () => {
        const { api, calls } = mockApi(() => json(401, { error: "unauthorized" }));
        const res = await api.getConsent("jwt");
        assert.deepEqual(res, { ok: false, kind: "unauthorized", status: 401 });
        assert.equal(calls.length, 2); // requête + tentative de refresh
        assert.equal(calls[1].url, "https://api.test/refresh");
    });

    it("401 puis refresh réussi -> la requête est rejouée", async () => {
        let n = 0;
        const { api, calls } = mockApi(({ url }) => {
            if (url.endsWith("/refresh")) return json(200, {});
            return ++n === 1 ? json(401, { error: "unauthorized" }) : json(200, CONSENT);
        });
        const res = await api.getConsent("jwt");
        assert.equal(res.ok, true);
        assert.equal(calls.length, 3);
    });

    it("403 wrong_user", async () => {
        const { api } = mockApi(() => json(403, { error: "wrong_user" }));
        assert.deepEqual(await api.getConsent("jwt"), { ok: false, kind: "wrong_user", status: 403 });
        assert.deepEqual(await api.postConsent("jwt", true), { ok: false, kind: "wrong_user", status: 403 });
    });

    it("400 invalid_request", async () => {
        const { api } = mockApi(() => json(400, { error: "invalid_request" }));
        assert.deepEqual(await api.getConsent("jwt"), { ok: false, kind: "invalid_request", status: 400 });
        assert.deepEqual(await api.postConsent("jwt", true), { ok: false, kind: "invalid_request", status: 400 });
    });

    it("erreur réseau et 500", async () => {
        const net = createOAuthApi(() => "https://api.test", (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch);
        assert.deepEqual(await net.getConsent("jwt"), { ok: false, kind: "network" });
        const { api } = mockApi(() => new Response("oops", { status: 500 }));
        assert.deepEqual(await api.postConsent("jwt", true), { ok: false, kind: "server", status: 500 });
    });

    it("double clic : une seule requête POST est émise", async () => {
        let resolve!: (r: Response) => void;
        const pending = new Promise<Response>(r => (resolve = r));
        const { api, calls } = mockApi(() => pending);
        const flight = createSingleFlight();
        const decide = () => flight(() => api.postConsent("jwt", true));
        const first = decide();
        const second = decide(); // double clic
        assert.equal(await second, undefined);
        resolve(json(200, { redirect_to: "http://127.0.0.1:1/cb" }));
        assert.equal((await first)?.ok, true);
        assert.equal(calls.length, 1);
        // une fois terminé, un nouveau clic est de nouveau possible
        resolve(json(200, { redirect_to: "x" }));
        assert.notEqual(await decide(), undefined);
    });
});

describe("appareils", () => {
    const DEVICE = {
        family_id: "0b9f0c3e-1111-4222-8333-444455556666",
        client_id: "chauffagistes-mobile",
        client_name: "Application Chauffagistes",
        device_name: null,
        created_at: "2026-11-01T10:00:00Z",
        last_used_at: "2026-12-15T10:00:00Z",
    };

    it("liste les appareils", async () => {
        const { api, calls } = mockApi(() => json(200, { devices: [DEVICE] }));
        assert.deepEqual(await api.listDevices(), { ok: true, data: [DEVICE] });
        assert.equal(calls[0].url, "https://api.test/oauth/devices");
        assert.equal(calls[0].init?.credentials, "include");
    });

    it("liste vide", async () => {
        const { api } = mockApi(() => json(200, { devices: [] }));
        assert.deepEqual(await api.listDevices(), { ok: true, data: [] });
    });

    it("révoque un appareil (DELETE)", async () => {
        const { api, calls } = mockApi(() => json(200, {}));
        assert.equal((await api.revokeDevice(DEVICE.family_id)).ok, true);
        assert.equal(calls[0].url, `https://api.test/oauth/devices/${DEVICE.family_id}`);
        assert.equal(calls[0].init?.method, "DELETE");
        assert.equal(calls[0].init?.credentials, "include");
    });

    it("révocation 404 -> not_found", async () => {
        const { api } = mockApi(() => json(404, { error: "not_found" }));
        assert.deepEqual(await api.revokeDevice("inconnu"), { ok: false, kind: "not_found", status: 404 });
    });

    it("401 -> unauthorized (liste et révocation)", async () => {
        const { api } = mockApi(() => json(401, { error: "unauthorized" }));
        assert.equal((await api.listDevices()).ok, false);
        const res = await api.revokeDevice("x");
        assert.deepEqual(res, { ok: false, kind: "unauthorized", status: 401 });
    });
});

describe("utilitaires", () => {
    it("loginUrl encode l'URL de retour", () => {
        assert.equal(
            loginUrl("https://auth.chauffagistes-btc.fr/consent?request=a.b.c"),
            "/login?redirect=https%3A%2F%2Fauth.chauffagistes-btc.fr%2Fconsent%3Frequest%3Da.b.c",
        );
        // le login décode `redirect` via searchParams : aller-retour exact
        const target = "https://auth.chauffagistes-btc.fr/consent?request=a.b.c";
        assert.equal(new URL(loginUrl(target), "https://x").searchParams.get("redirect"), target);
    });

    it("loginUrl propage le mode embedded sans toucher à redirect", () => {
        const target = "https://auth.chauffagistes-btc.fr/consent?request=a.b.c&display=embedded";
        const url = new URL(loginUrl(target, { embedded: true }), "https://x");
        assert.equal(url.searchParams.get("display"), "embedded");
        assert.equal(url.searchParams.get("redirect"), target);
        assert.equal(new URL(loginUrl(target), "https://x").searchParams.get("display"), null);
    });

    it("isEmbedded n'accepte que display=embedded", () => {
        assert.equal(isEmbedded(new URLSearchParams("display=embedded")), true);
        assert.equal(isEmbedded(new URLSearchParams("display=full")), false);
        assert.equal(isEmbedded(new URLSearchParams("")), false);
    });

    it("formatRelative en français", () => {
        const now = new Date("2026-12-16T12:00:00Z");
        assert.equal(formatRelative("2026-12-16T11:59:30Z", now), "à l'instant");
        assert.equal(formatRelative("2026-12-16T11:55:00Z", now), "il y a 5 minutes");
        assert.equal(formatRelative("2026-12-14T12:00:00Z", now), "avant-hier");
        assert.equal(formatRelative("not a date", now), "date inconnue");
    });

    it("formatDate en français", () => {
        assert.equal(formatDate("2026-11-12T10:00:00Z"), "12 novembre 2026");
    });
});
