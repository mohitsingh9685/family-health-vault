"use client";

import { useEffect, useRef, useState } from "react";

// undefined means hydration is pending; null means the link is missing/invalid.
// Tokens stay in memory and are never sent in a page URL or persisted in storage.
export function useRecoveryToken() {
  const captured = useRef<{ token: string | null } | null>(null);
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!captured.current) {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const values = params.getAll("token");
      const candidate = values.length === 1 ? values[0] : "";
      captured.current = { token: /^[A-Za-z0-9_-]{43}$/.test(candidate) ? candidate : null };
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }

    // Keep the original fragment through React's development effect replay.
    const value = captured.current.token;
    let active = true;
    queueMicrotask(() => { if (active) setToken(value); });
    return () => { active = false; };
  }, []);

  return token;
}
