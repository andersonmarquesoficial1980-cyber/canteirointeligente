-- Lembrete push 1 dia antes das férias programadas. 10:30 UTC = 07:30 Brasília.
-- O secret fica no vault (workflux_ferias_lembrete_cron) e em FERIAS_LEMBRETE_CRON_SECRET (função).
select cron.unschedule(jobid) from cron.job where jobname = 'ferias-lembrete-diario';
select cron.schedule('ferias-lembrete-diario','30 10 * * *',$$
select net.http_post(url := 'https://ucgcqexunnsrffzrfhqu.supabase.co/functions/v1/ferias-lembrete-diario',
 headers := jsonb_build_object('Content-Type','application/json','x-workflux-ferias-secret',(select decrypted_secret from vault.decrypted_secrets where name='workflux_ferias_lembrete_cron')),
 body := '{}'::jsonb) as request_id; $$);
