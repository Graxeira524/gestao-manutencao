-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 06a: novo status "não executada"
-- =====================================================================
-- Executar SEPARADAMENTE e antes de 20261202000200: o Postgres só permite
-- usar um novo valor de enum depois que a transação que o criou termina.
alter type public.request_status add value if not exists 'nao_executada' before 'concluida';
