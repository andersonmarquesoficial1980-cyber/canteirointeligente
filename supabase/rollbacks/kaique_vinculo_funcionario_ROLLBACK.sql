-- Desfaz o vínculo do perfil do Kaique com o funcionário
update public.profiles set employee_id = null where id = '0d657df7-2b2f-4360-87f0-4b74239dc648' and employee_id = 'e94776c4-46ae-4e7a-95a7-2972d05891cf';
