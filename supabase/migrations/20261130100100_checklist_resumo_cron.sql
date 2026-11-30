-- cron 10:30 UTC = 07:30 Brasília. O secret fica no vault (workflux_checklist_resumo_cron) e em CHECKLIST_RESUMO_CRON_SECRET.
select cron.schedule('checklist-resumo-diario','30 10 * * *',$$
select net.http_post(url := 'https://ucgcqexunnsrffzrfhqu.supabase.co/functions/v1/checklist-resumo-diario',
 headers := jsonb_build_object('Content-Type','application/json','x-workflux-checklist-secret',(select decrypted_secret from vault.decrypted_secrets where name='workflux_checklist_resumo_cron')),
 body := '{}'::jsonb) as request_id; $$);
