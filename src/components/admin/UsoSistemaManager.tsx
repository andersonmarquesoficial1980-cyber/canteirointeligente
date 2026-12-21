import { useNavState } from "@/hooks/useNavState";
import { useEffect, useMemo, useState } from "react";
import { Activity, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Linha = {
  user_id: string; nome: string; perfil: string | null; modulo: string | null; rota: string;
  dispositivo: string | null; acessos: number; dias: number; dias_usuario: number; ultimo: string;
};

const NOMES_MODULO: Record<string, string> = {
  home: "Início", rdo: "RDO", obras: "Obras", equipamentos: "Equipamentos", "equipment-diary": "Diário de Equipamento",
  abastecimento: "Abastecimento", manutencao: "Manutenção", carreteiros: "Carreteiros", programador: "Programador",
  rh: "RH", "gestao-pessoas": "Gestão de Pessoas", "gestao-frotas": "Gestão de Frotas", relatorios: "Relatórios",
  dashboards: "Dashboards", sst: "SST", admin: "Painel Admin", checklist: "Checklist", engenharia: "Engenharia",
  encarregado: "Encarregado", demandas: "Demandas", documentos: "Documentos", refeicoes: "Refeições",
};
const nomeModulo = (m: string | null) => (m ? NOMES_MODULO[m] || m : "—");
const iso = (d: Date) => d.toLocaleDateString("sv-SE");
const fmt = (s: string) => new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function UsoSistemaManager() {
  const hoje = new Date();
  const [inicio, setInicio] = useNavState("UsoSistemaManager.inicio", iso(new Date(hoje.getTime() - 29 * 86400000)));
  const [fim, setFim] = useNavState("UsoSistemaManager.fim", iso(hoje));
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [filtroUsuario, setFiltroUsuario] = useNavState<string | null>("UsoSistemaManager.filtroUsuario", null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setErro(null);
    (supabase as any).rpc("wf_uso_relatorio", { _inicio: inicio, _fim: fim }).then(({ data, error }: any) => {
      if (!vivo) return;
      if (error) setErro(error.message?.includes("permiss") ? "Somente o administrador total pode ver o uso do sistema." : error.message);
      setLinhas((data || []).map((r: any) => ({ ...r, acessos: Number(r.acessos), dias: Number(r.dias), dias_usuario: Number(r.dias_usuario) })));
      setCarregando(false);
    });
    return () => { vivo = false; };
  }, [inicio, fim]);

  const base = useMemo(() => (filtroUsuario ? linhas.filter((l) => l.user_id === filtroUsuario) : linhas), [linhas, filtroUsuario]);

  const porModulo = useMemo(() => {
    const m = new Map<string, { acessos: number; usuarios: Set<string>; ultimo: string }>();
    base.forEach((l) => {
      const k = l.modulo || "—";
      const v = m.get(k) || { acessos: 0, usuarios: new Set<string>(), ultimo: l.ultimo };
      v.acessos += l.acessos; v.usuarios.add(l.user_id); if (l.ultimo > v.ultimo) v.ultimo = l.ultimo;
      m.set(k, v);
    });
    return [...m.entries()].map(([k, v]) => ({ modulo: k, acessos: v.acessos, usuarios: v.usuarios.size, ultimo: v.ultimo }))
      .sort((a, b) => b.acessos - a.acessos);
  }, [base]);

  const porUsuario = useMemo(() => {
    const m = new Map<string, { nome: string; perfil: string | null; acessos: number; dias: number; ultimo: string; modulos: Set<string>; aparelhos: Map<string, number> }>();
    base.forEach((l) => {
      const v = m.get(l.user_id) || { nome: l.nome, perfil: l.perfil, acessos: 0, dias: 0, ultimo: l.ultimo, modulos: new Set<string>(), aparelhos: new Map<string, number>() };
      v.acessos += l.acessos; v.dias = l.dias_usuario; if (l.ultimo > v.ultimo) v.ultimo = l.ultimo;
      if (l.modulo) v.modulos.add(l.modulo);
      const ap = l.dispositivo || "—"; v.aparelhos.set(ap, (v.aparelhos.get(ap) || 0) + l.acessos);
      m.set(l.user_id, v);
    });
    return [...m.entries()].map(([id, v]) => ({
      id, ...v, aparelho: [...v.aparelhos.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "—",
    })).sort((a, b) => b.acessos - a.acessos);
  }, [base]);

  const porTela = useMemo(() => {
    const m = new Map<string, { modulo: string | null; acessos: number; usuarios: Set<string> }>();
    base.forEach((l) => {
      const v = m.get(l.rota) || { modulo: l.modulo, acessos: 0, usuarios: new Set<string>() };
      v.acessos += l.acessos; v.usuarios.add(l.user_id); m.set(l.rota, v);
    });
    return [...m.entries()].map(([rota, v]) => ({ rota, modulo: v.modulo, acessos: v.acessos, usuarios: v.usuarios.size }))
      .sort((a, b) => b.acessos - a.acessos);
  }, [base]);

  const totalAcessos = base.reduce((s, l) => s + l.acessos, 0);
  const th = "text-left px-3 py-2 text-xs font-medium text-muted-foreground";
  const td = "px-3 py-2 text-sm";

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Activity className="w-5 h-5" />
        <h2 className="text-lg font-semibold">Uso do sistema</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Registra quem abriu cada tela, quando e em que aparelho. Não registra o conteúdo lançado. Guardado por 12 meses.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Início<Input type="date" value={inicio} max={fim} onChange={(e) => e.target.value && setInicio(e.target.value)} /></label>
        <label className="text-sm">Fim<Input type="date" value={fim} min={inicio} onChange={(e) => e.target.value && setFim(e.target.value)} /></label>
        {filtroUsuario && (
          <button className="text-sm underline" onClick={() => setFiltroUsuario(null)}>
            Ver todos (filtrando: {porUsuario.find((u) => u.id === filtroUsuario)?.nome || "usuário"})
          </button>
        )}
      </div>

      {carregando ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>
      ) : erro ? (
        <p className="text-sm text-destructive">{erro}</p>
      ) : linhas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum acesso registrado no período. O registro começou em 05/12/2026.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Acessos</div><div className="text-2xl text-operational-value font-semibold">{totalAcessos.toLocaleString("pt-BR")}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Usuários ativos</div><div className="text-2xl text-operational-value font-semibold">{porUsuario.length}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Módulos usados</div><div className="text-2xl text-operational-value font-semibold">{porModulo.length}</div></div>
          </div>

          <Tabs defaultValue="modulos">
            <TabsList>
              <TabsTrigger value="modulos">Por módulo</TabsTrigger>
              <TabsTrigger value="usuarios">Por usuário</TabsTrigger>
              <TabsTrigger value="telas">Por tela</TabsTrigger>
            </TabsList>

            <TabsContent value="modulos">
              <div className="rounded-lg border overflow-auto">
                <table className="w-full"><thead><tr className="border-b"><th className={th}>Módulo</th><th className={th}>Acessos</th><th className={th}>Usuários</th><th className={th}>Último acesso</th></tr></thead>
                  <tbody>{porModulo.map((r) => (
                    <tr key={r.modulo} className="border-b last:border-0"><td className={td}>{nomeModulo(r.modulo)}</td><td className={td}>{r.acessos}</td><td className={td}>{r.usuarios}</td><td className={td}>{fmt(r.ultimo)}</td></tr>
                  ))}</tbody></table>
              </div>
            </TabsContent>

            <TabsContent value="usuarios">
              <div className="rounded-lg border overflow-auto">
                <table className="w-full"><thead><tr className="border-b"><th className={th}>Usuário</th><th className={th}>Perfil</th><th className={th}>Acessos</th><th className={th}>Dias com uso</th><th className={th}>Módulos</th><th className={th}>Aparelho</th><th className={th}>Último acesso</th></tr></thead>
                  <tbody>{porUsuario.map((r) => (
                    <tr key={r.id} className="border-b last:border-0 cursor-pointer hover:bg-muted/50" onClick={() => setFiltroUsuario(r.id)} title="Filtrar por este usuário">
                      <td className={td}>{r.nome}</td><td className={td}>{r.perfil || "—"}</td><td className={td}>{r.acessos}</td><td className={td}>{r.dias}</td>
                      <td className={td}>{[...r.modulos].map(nomeModulo).join(", ")}</td><td className={td}>{r.aparelho}</td><td className={td}>{fmt(r.ultimo)}</td>
                    </tr>
                  ))}</tbody></table>
              </div>
            </TabsContent>

            <TabsContent value="telas">
              <div className="rounded-lg border overflow-auto">
                <table className="w-full"><thead><tr className="border-b"><th className={th}>Tela</th><th className={th}>Módulo</th><th className={th}>Acessos</th><th className={th}>Usuários</th></tr></thead>
                  <tbody>{porTela.map((r) => (
                    <tr key={r.rota} className="border-b last:border-0"><td className={td + " font-mono text-xs"}>{r.rota}</td><td className={td}>{nomeModulo(r.modulo)}</td><td className={td}>{r.acessos}</td><td className={td}>{r.usuarios}</td></tr>
                  ))}</tbody></table>
              </div>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
