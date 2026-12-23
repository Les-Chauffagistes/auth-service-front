"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Footer from "./Footer";
import { isEmbedded } from "@/lib/oauth";

// Parcours d'authentification : pas de footer, pour ne pas proposer de liens qui sortent du flux.
const AUTH_PATHS = ["/login", "/register", "/consent"];

function FooterGate() {
    const path = usePathname();
    const searchParams = useSearchParams();
    // Affichée dans l'app (?display=embedded) : jamais de footer, quelle que soit la page.
    if (isEmbedded(searchParams)) return null;
    if (AUTH_PATHS.some(p => path === p || path.startsWith(`${p}/`))) return null;
    return <Footer />;
}

export default function SiteFooter() {
    // useSearchParams exige une frontière Suspense ; pendant le chargement, on n'affiche rien.
    return (
        <Suspense fallback={null}>
            <FooterGate />
        </Suspense>
    );
}
