import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Session } from "@supabase/supabase-js";
import { setMonitoringUser } from "@/lib/monitoring";
import { loadCurrentCompany, setCurrentCompany } from "@/config/company";

/** Force-clear everything and redirect to clean login */
function forceLogout() {
  try { localStorage.clear(); } catch {}
  try { sessionStorage.clear(); } catch {}
  window.location.replace("/");
}

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Safety timeout — never stay loading forever (5s cobre conexões lentas em campo)
    const safetyTimeout = setTimeout(() => {
      setLoading(false);
    }, 5000);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, sess) => {
      setMonitoringUser(sess?.user ? { id: sess.user.id } : null);
      if (_event === "SIGNED_OUT") {
        setCurrentCompany(null, null);
        setSession(null);
        setLoading(false);
        clearTimeout(safetyTimeout);
        return;
      }

      if (sess?.user && (_event === "SIGNED_IN" || _event === "INITIAL_SESSION" || _event === "USER_UPDATED")) void loadCurrentCompany();
      setSession(sess);
      setLoading(false);
      clearTimeout(safetyTimeout);
    });

    // Initial session check (non-blocking, sem validações extras)
    supabase.auth.getSession()
      .then(({ data: { session: sess } }) => {
        if (sess?.user) void loadCurrentCompany();
        setSession(sess);
        setLoading(false);
        clearTimeout(safetyTimeout);
      })
      .catch(() => {
        setSession(null);
        setLoading(false);
        clearTimeout(safetyTimeout);
      });

    return () => {
      subscription.unsubscribe();
      clearTimeout(safetyTimeout);
    };
  }, []);

  const signOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch {}
    forceLogout();
  };

  return { session, loading, signOut };
}

