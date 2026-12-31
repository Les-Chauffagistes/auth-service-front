"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import styles from "./page.module.css";
import { components } from "@chauffagistes/cmn";
import { getMe, getProviders, logOut, type LinkedProviders } from "./api";
import LinkWithSearchParams from "./components/LinkWithSearchParams";
import DeleteAccount, { DeletionRequested } from "./components/DeleteAccount";
import { oauthApi } from "@/lib/oauthClient";
import { formatRelative, type Device } from "@/lib/oauth";

type User = components["schemas"]["User"];
/** undefined : en cours de chargement, null : échec */
type Loaded<T> = T | null | undefined;

const MAX_DEVICES = 3;

function AccountCards({ user }: Readonly<{ user: User }>) {
  const [providers, setProviders] = useState<Loaded<LinkedProviders>>(undefined);
  const [devices, setDevices] = useState<Loaded<Device[]>>(undefined);

  useEffect(() => {
    getProviders().then(setProviders).catch(() => setProviders(null));
    oauthApi.listDevices().then(res => setDevices(
        res.ok
            ? [...res.data].sort((a, b) => b.last_used_at.localeCompare(a.last_used_at))
            : null,
    ));
  }, []);

  const methods = providers && [
    { name: "Identifiant et mot de passe", linked: providers.credentials, detail: providers.username ?? "Compte lié" },
    { name: "Discord", linked: providers.discord, detail: "Compte lié" },
    { name: "Lightning", linked: providers.lightning, detail: "Connexion avec votre wallet" },
  ];
  const linkedCount = methods ? methods.filter(m => m.linked).length : 0;

  return (
      <>
        <section className={`${styles.card} ${styles.profile}`}>
          <div className={styles.avatar} aria-hidden="true">{Array.from(user.pseudo ?? "?")[0]?.toUpperCase()}</div>
          <div className={styles.who}>
            <h1>{user.pseudo}</h1>
            <p className={styles.muted}>
              Identifiant du compte : {user.user_id}{" "}
              <CopyButton value={String(user.user_id)} />
            </p>
          </div>
        </section>

        <div className={styles.grid}>
          <section className={styles.card}>
            <div className={styles.cardHead}>
              <h2>Méthodes de connexion</h2>
              {methods && <span className={styles.muted}>{linkedCount} sur {methods.length}</span>}
            </div>
            {providers === undefined && <p className={styles.muted} role="status">Chargement…</p>}
            {providers === null && <p className={styles.error} role="alert">Impossible de charger vos méthodes de connexion.</p>}
            {methods && linkedCount === 1 && (
                <p className={styles.tip}>
                  Liez une deuxième méthode pour garder l&apos;accès à votre compte si vous perdez la première.
                </p>
            )}
            {methods && (
                <ul className={styles.list}>
                  {methods.map(method => (
                      <li key={method.name}>
                        <div className={styles.info}>
                          <strong>{method.name}</strong>
                          <p className={styles.muted}>{method.linked ? method.detail : "Non lié"}</p>
                        </div>
                        {method.linked
                            ? <span className={styles.linked}>Lié</span>
                            : <LinkWithSearchParams
                                className={styles.action}
                                href={{ pathname: "/login", query: { flow: "link" } }}
                                aria-label={`Lier ${method.name}`}
                            >Lier</LinkWithSearchParams>}
                      </li>
                  ))}
                </ul>
            )}
          </section>

          <section className={styles.card}>
            <div className={styles.cardHead}>
              <h2>Appareils connectés</h2>
              <Link href="/devices" className={styles.textLink}>
                Gérer{devices?.length ? ` (${devices.length})` : ""}
              </Link>
            </div>
            {devices === undefined && <p className={styles.muted} role="status">Chargement…</p>}
            {devices === null && <p className={styles.error} role="alert">Impossible de charger vos appareils.</p>}
            {devices?.length === 0 && <p className={styles.muted}>Aucun appareil connecté</p>}
            {!!devices?.length && (
                <ul className={styles.list}>
                  {devices.slice(0, MAX_DEVICES).map(device => (
                      <li key={device.family_id}>
                        <div className={styles.info}>
                          <strong>{device.device_name ?? "Appareil sans nom"}</strong>
                          <p className={styles.muted}>
                            {device.client_name} · actif {formatRelative(device.last_used_at)}
                          </p>
                        </div>
                      </li>
                  ))}
                </ul>
            )}
          </section>
        </div>
      </>
  );
}

function CopyButton({ value }: Readonly<{ value: string }>) {
  const [label, setLabel] = useState("Copier");

  return (
      <button
          type="button"
          className={styles.textLink}
          aria-live="polite"
          onClick={() => {
            // navigator.clipboard est absent hors contexte sécurisé (HTTP)
            Promise.resolve()
                .then(() => navigator.clipboard.writeText(value))
                .then(() => setLabel("Copié"))
                .catch(() => setLabel("Copie impossible"));
          }}
      >
        {label}
      </button>
  );
}

function HomeContent() {
  const [user, setUser] = useState<Loaded<User>>(undefined);
  const [deletionRequested, setDeletionRequested] = useState(false);
  const searchParams = useSearchParams();
  const redirect = searchParams.get("redirect");
  const appName = searchParams.get("appname");

  useEffect(() => {
    getMe().then(setUser).catch(() => setUser(null));
  }, []);

  if (deletionRequested) {
    return (
        <div className={styles.page}>
          <div className={styles.main}>
            <DeletionRequested />
          </div>
        </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.main}>
        {redirect && (
            <div className={`${styles.card} ${styles.redirectCard}`}>
              <p>
                {appName ? <>Vous étiez sur <strong>{appName}</strong>.</> : "Vous aviez une navigation en cours."}
              </p>
              <button
                  type="button"
                  className={"secondary"}
                  onClick={() => {
                    window.location.href = redirect;
                  }}
              >
                  {appName ? `Revenir sur ${appName}` : "Revenir à la page précédente"}
              </button>
            </div>
        )}
        {user === undefined && <p className={styles.center} role="status">Chargement…</p>}
        {user === null && (
            <div className={styles.center}>
              <p>Pas connecté</p>
              <LinkWithSearchParams href="/login" className={styles.action}>Se connecter</LinkWithSearchParams>
            </div>
        )}
        {user && <>
            <AccountCards user={user} />
            <button type="button" className={`tertiary ${styles.logout}`} onClick={async () => logOut().then(() => {
              setUser(null);
            })}>Se déconnecter
            </button>
            <DeleteAccount onDeleted={() => setDeletionRequested(true)} />
        </>}
      </div>
    </div>
  );
}

export default function Home() {
  return (
      <Suspense fallback={null}>
        <HomeContent />
      </Suspense>
  );
}
