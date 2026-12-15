-- KONTROLA ZABEZPEČENÍ (jen čte - nic nemění, jde pustit kdykoli a opakovaně)
--
-- Supabase -> SQL Editor -> New query -> vlož celý soubor -> Run.
-- Výsledek je tabulka. Prázdná tabulka = nic podezřelého.
-- Každý řádek je místo, na které se má někdo podívat (ne nutně chyba).
--
-- Co hledá:
--   1) tabulky bez zapnuté ochrany řádků (RLS) - k těm by se dostal kdokoli s veřejným klíčem
--   2) tabulky se zapnutou RLS, ale bez jediného pravidla (nečte je nikdo kromě serveru - obvykle záměr)
--   3) pravidla, která dovolují ZÁPIS komukoli (using / with check = true)
--   4) funkce "security definer" bez pevného search_path
--   5) veřejná úložiště souborů (buckety) - veřejné mají být jen obrázky určené ke zveřejnění
--   6) pohledy (views), které obcházejí RLS (bez security_invoker)

select '1 tabulka bez RLS' as nalez, c.relname::text as kde, '' as podrobnosti
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity

union all
select '2 RLS bez pravidel (jen server)', c.relname::text, ''
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
   and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)

union all
select '3 zápis povolený komukoli', p.tablename::text, p.policyname || ' (' || p.cmd || ', role: ' || array_to_string(p.roles, ',') || ')'
  from pg_policies p
 where p.schemaname in ('public', 'storage') and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
   and (coalesce(p.qual, 'true') = 'true') and (coalesce(p.with_check, 'true') = 'true')

union all
select '4 security definer bez search_path', pr.proname::text, pg_get_function_identity_arguments(pr.oid)
  from pg_proc pr join pg_namespace n on n.oid = pr.pronamespace
 where n.nspname = 'public' and pr.prosecdef
   and not exists (select 1 from unnest(coalesce(pr.proconfig, '{}'::text[])) cfg where cfg like 'search_path=%')

union all
select '5 veřejný bucket', b.id::text, 'limit: ' || coalesce(b.file_size_limit::text, 'žádný') || ', typy: ' || coalesce(array_to_string(b.allowed_mime_types, ','), 'jakékoli')
  from storage.buckets b where b.public

union all
select '6 pohled obchází RLS', c.relname::text, ''
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'v'
   and not coalesce((select option_value = 'true' from pg_options_to_table(c.reloptions) where option_name = 'security_invoker'), false)

order by 1, 2;
