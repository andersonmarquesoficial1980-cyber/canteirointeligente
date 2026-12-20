import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ArrowLeft, LogOut, Settings } from "lucide-react";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useSmartBack } from "@/hooks/useSmartBack";
import logoCi from "@/assets/logo-workflux.png";

interface Props {
  title: string;
  backTo?: string;
}

export default function EquipmentHeader({ title, backTo = "/equipamentos" }: Props) {
  const navigate = useNavigate();
  const goBack = useSmartBack(backTo);
  const { isAdmin } = useIsAdmin();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    localStorage.clear();
    sessionStorage.clear();
    // Não precisa restaurar — usuário saiu do sistema
    window.location.href = "/";
  };

  return (
    <header className="flex flex-wrap items-center justify-between gap-1 px-4 py-3 bg-header-gradient sm:sticky top-0 z-50 shadow-lg">
      <div className="flex min-w-0 items-center gap-1 sm:gap-3">
        <Button variant="ghost" size="icon" onClick={goBack} className="text-primary-foreground hover:bg-white/15">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div className="relative shrink-0">
          <img src={logoCi} alt="Workflux" className="h-11 object-contain drop-shadow-lg" />
          <div className="absolute inset-0 rounded-full bg-white/20 blur-md -z-10 scale-110" />
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <span className="block font-display font-extrabold text-sm text-primary-foreground leading-tight">Workflux</span>
          <span className="block text-[11px] text-primary-foreground/80 font-medium leading-tight">{title}</span>
        </div>
      </div>
      <div className="ml-auto flex items-center gap-1">
        {isAdmin && (
          <Button variant="ghost" size="icon" onClick={() => navigate("/admin/configuracoes")} className="text-primary-foreground hover:bg-white/15">
            <Settings className="w-4 h-4" />
          </Button>
        )}
        <Button variant="ghost" size="icon" onClick={handleLogout} className="text-primary-foreground hover:bg-white/15">
          <LogOut className="w-4 h-4" />
        </Button>
      </div>
    </header>
  );
}
