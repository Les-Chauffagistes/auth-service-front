"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import styles from "./devices.module.css";
import Popup from "../components/Popup";
import { oauthApi } from "@/lib/oauthClient";
import { formatDate, formatRelative, loginUrl, type Device } from "@/lib/oauth";

type Status = "loading" | "ready" | "error";

export default function DevicesPage() {
    const [devices, setDevices] = useState<Device[]>([]);
    const [status, setStatus] = useState<Status>("loading");
    const [toRevoke, setToRevoke] = useState<Device | null>(null);
    const [revoking, setRevoking] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);

    const goToLogin = () => {
        window.location.href = loginUrl(window.location.href);
    };

    const refetch = useCallback(async () => {
        const res = await oauthApi.listDevices();
        if (res.ok) {
            setDevices(res.data);
            setStatus("ready");
        } else if (res.kind === "unauthorized") {
            window.location.href = loginUrl(window.location.href);
        } else {
            setStatus("error");
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void refetch();
    }, [refetch]);

    async function confirmRevoke() {
        if (!toRevoke || revoking) return;
        const target = toRevoke;
        setRevoking(true);
        setNotice(null);
        const previous = devices;
        setDevices(previous.filter(d => d.family_id !== target.family_id)); // optimiste
        setToRevoke(null);
        const res = await oauthApi.revokeDevice(target.family_id);
        setRevoking(false);
        if (!res.ok && res.kind === "unauthorized") {
            goToLogin();
            return;
        }
        if (!res.ok && res.kind !== "not_found") {
            setDevices(previous); // rollback
            setNotice(
                res.kind === "network"
                    ? "Impossible de joindre le serveur, l'appareil n'a pas été déconnecté."
                    : "La déconnexion de l'appareil a échoué. Réessayez.",
            );
        }
        // 404 : déjà révoqué ou inconnu, l'état optimiste est correct.
        await refetch();
    }

    return (
        <div className={styles.page}>
            <div className={styles.main}>
                <div className={styles.header}>
                    <h1>Appareils connectés</h1>
                    <p>Les applications et relais autorisés à accéder à votre compte.</p>
                </div>

                {notice && <p className={styles.error} role="alert">{notice}</p>}

                {status === "loading" && <p className={styles.muted} role="status">Chargement…</p>}

                {status === "error" && (
                    <div className={styles.empty}>
                        <p className={styles.error} role="alert">Impossible de charger vos appareils.</p>
                        <button type="button" className="primary" onClick={() => { setStatus("loading"); void refetch(); }}>
                            Réessayer
                        </button>
                    </div>
                )}

                {status === "ready" && devices.length === 0 && (
                    <p className={styles.empty}>Aucun appareil connecté</p>
                )}

                {status === "ready" && devices.length > 0 && (
                    <ul className={styles.list}>
                        {devices.map(device => (
                            <li key={device.family_id} className={styles.item}>
                                <div className={styles.info}>
                                    <h3>{device.device_name ?? "Appareil sans nom"}</h3>
                                    <p>{device.client_name}</p>
                                    <p className={styles.muted}>
                                        Connecté le {formatDate(device.created_at)} · Dernière activité {formatRelative(device.last_used_at)}
                                    </p>
                                </div>
                                <button type="button" className="danger" onClick={() => setToRevoke(device)}>
                                    Déconnecter
                                </button>
                            </li>
                        ))}
                    </ul>
                )}

                <Link href="/" className={styles.back}>Retour</Link>
            </div>

            <Popup isOpen={toRevoke !== null} onClose={() => setToRevoke(null)}>
                <div className={styles.confirm}>
                    <h2>Déconnecter cet appareil ?</h2>
                    <p>
                        <strong>{toRevoke?.device_name ?? "Appareil sans nom"}</strong> ({toRevoke?.client_name}) perdra
                        l&apos;accès à votre compte et devra se reconnecter.
                    </p>
                    <div className={styles.confirmActions}>
                        <button type="button" className="danger" disabled={revoking} onClick={confirmRevoke}>
                            Déconnecter
                        </button>
                        <button type="button" className="secondary" onClick={() => setToRevoke(null)}>
                            Annuler
                        </button>
                    </div>
                </div>
            </Popup>
        </div>
    );
}
