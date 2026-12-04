-- Fails if the API roles can reach a table without RLS (CI runs it after the migrations).
-- Alembic's own table was one until migration 0011.
do $$
declare open_tables text;
begin
  select string_agg(distinct c.relname, ', ') into open_tables
  from pg_class c, unnest(array['anon', 'authenticated']) as r(role)
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and not c.relrowsecurity
    and has_table_privilege(r.role, c.oid, 'select, insert, update, delete, truncate');
  if open_tables is not null then
    raise exception 'No RLS, but open to anon/authenticated: %', open_tables;
  end if;
end $$;
