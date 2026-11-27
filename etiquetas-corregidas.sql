do $migration$
declare
  definition text := pg_get_functiondef('public.c8_validate_ficha()'::regprocedure);
  pattern constant text := $pattern$(new[.]workflow_status[[:space:]]+not[[:space:]]+in[[:space:]]*[(])([^()]*)[)]$pattern$;
  catalog text[];
begin
  catalog := regexp_match(definition, pattern, 'i');
  if catalog is null or (select count(*) from regexp_matches(definition, pattern, 'gi')) <> 1 then
    raise exception 'No se pudo identificar una única lista de etiquetas en c8_validate_ficha.';
  end if;
  if strpos(catalog[2], quote_literal('Conversación inicial')) = 0 then
    execute regexp_replace(definition, pattern, $replace$\1'Conversación inicial', \2)$replace$, 'i');
  end if;
end;
$migration$;
