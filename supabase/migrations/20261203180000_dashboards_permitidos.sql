-- WF Dashboards: controle granular de quais dashboards cada usuário pode abrir.
-- Mesmo padrão de relatorios_permitidos: NULL = todos, array vazio = nenhum, array preenchido = somente os listados.
-- Aditivo e idempotente; não altera nenhuma permissão existente (todo mundo continua com NULL = todos).
ALTER TABLE public.user_permissions
  ADD COLUMN IF NOT EXISTS dashboards_permitidos text[] DEFAULT NULL;
