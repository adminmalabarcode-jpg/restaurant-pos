"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { LoginForm, type LoginBrand } from "@/components/auth/LoginForm";

/**
 * A business's own sign-in page (app.malabarcode.com/<slug>), for the own-login add-on.
 * Unknown link, or the add-on switched off: the common Malabar Code sign-in, so no one is locked out.
 */
function BrandedLogin() {
  const { slug } = useParams<{ slug: string }>();
  const [brand, setBrand] = useState<LoginBrand | null | undefined>(undefined);

  useEffect(() => {
    let off = false;
    supabaseBrowser()
      .rpc("login_brand", { p_slug: slug })
      .then(({ data }) => {
        if (off) return;
        const b = (data ?? null) as LoginBrand | null;
        setBrand(b);
        if (b?.name) document.title = `${b.name} · Sign in`;
      });
    return () => {
      off = true;
    };
  }, [slug]);

  if (brand === undefined) return <main className="min-h-screen bg-[#f3f3f1]" aria-busy="true" />;
  return <LoginForm brand={brand} />;
}

export default function BrandedLoginPage() {
  return (
    <Suspense>
      <BrandedLogin />
    </Suspense>
  );
}
