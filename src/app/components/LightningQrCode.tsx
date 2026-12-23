"use client";

import {components} from '@chauffagistes/cmn';
import {useState} from 'react';
import {Copy, ExternalLink, QrCode} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import {exchangeCode} from '../api';
import {config} from "@/lib/config";

type LightningQrCodeProps = {
    challenge: components["schemas"]["LNChallenge"] | null,
    onLogin: (payload: components["schemas"]["ExchangeCodePayload"]) => void,
    onSignupDisabled?: () => void
}

export default function LightningQrCode({challenge, onLogin, onSignupDisabled}: Readonly<LightningQrCodeProps>) {
    const [copied, setCopied] = useState(false)
    let lnurl: string | null = null
    if (challenge) {
        lnurl = `lightning:${challenge.lnurl}`
        const ws = new WebSocket(`${config.AUTH_API_URL}/lightning/ws?k1=${challenge.k1}`);
        ws.onmessage = (ev) => {
            const data = JSON.parse(ev.data)
            if (data.status === "ERROR") {
                onSignupDisabled?.()
                return
            }
            exchangeCode(data.code).then(payload => onLogin(payload));
        }
    }
    async function copyLink() {
        if (!lnurl) return;
        try {
            await navigator.clipboard.writeText(lnurl.replace(/^lightning:/, ""));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // Presse-papiers indisponible (contexte non sécurisé) : l'utilisateur peut utiliser le QR code.
        }
    }

    return (
        <div className="ln-block">
            {/* Action principale sur mobile : ouvrir directement le portefeuille installé. */}
            <a
                className={`ln-open${lnurl ? "" : " disabled"}`}
                href={lnurl ?? undefined}
                aria-disabled={!lnurl}
            >
                <ExternalLink size={18} aria-hidden="true"/>
                Ouvrir mon portefeuille Lightning
            </a>
            <button type="button" className="ln-copy" onClick={copyLink} disabled={!lnurl}>
                <Copy size={16} aria-hidden="true"/>
                <span role="status">{copied ? "Lien copié" : "Copier le lien"}</span>
            </button>

            {/* Un QR code ne se scanne pas depuis le même écran : masqué sur mobile (voir login.css). */}
            <div className="ln-qr">
                <p className="ln-qr-caption">Ou scannez avec un portefeuille sur un autre appareil</p>
                <div className="ln-qr-box">
                    {lnurl && <QRCodeSVG value={lnurl} width="100%" role="img" aria-label="QR code de connexion Lightning"/>}
                    {!lnurl && <QrCode color="var(--orange)" size={32} aria-hidden="true"/>}
                </div>
            </div>
        </div>
    )
}