begin;

alter table public.c8_records
  add column if not exists preauthorized_amount numeric,
  add column if not exists approved_amount numeric;

grant insert (preauthorized_amount, approved_amount),
      update (preauthorized_amount, approved_amount)
  on public.c8_records to authenticated;

-- Preserve the installed agent restrictions for all other fields.
do $migration$
declare
  fn regprocedure := to_regprocedure('public.c8_agent_label_only()');
  definition text;
  adjusted text;
  fields constant text := ' - ''preauthorized_amount'' - ''approved_amount''';
begin
  if fn is null then return; end if;
  definition := pg_get_functiondef(fn);
  if strpos(definition, fields) > 0 then return; end if;
  adjusted := regexp_replace(definition,
    $pattern$(to_jsonb\((new|old)\)[[:space:]]*-[[:space:]]*'workflow_status')$pattern$,
    '\1' || fields, 'gi');
  if adjusted = definition or
     (select count(*) from regexp_matches(adjusted,
       $pattern$'workflow_status' - 'preauthorized_amount' - 'approved_amount'$pattern$, 'g')) <> 2 then
    raise exception 'La regla instalada de edición del asesor difiere de la esperada.';
  end if;
  execute adjusted;
end;
$migration$;

create or replace function public.c8_validate_lead_amounts()
returns trigger language plpgsql set search_path = '' as $$
declare
  previous_preapproved numeric;
  previous_approved numeric;
begin
  if tg_op = 'UPDATE' then
    previous_preapproved := old.preauthorized_amount;
    previous_approved := old.approved_amount;
  end if;

  if new.preauthorized_amount is distinct from previous_preapproved and (
    new.workflow_status is distinct from 'En proceso' or new.preauthorized_amount is null
    or new.preauthorized_amount not between 0.01 and 999999999999.99
    or round(new.preauthorized_amount, 2) <> new.preauthorized_amount
  ) then
    raise exception 'Captura un monto preautorizado válido con la etiqueta En proceso.';
  end if;

  if new.approved_amount is distinct from previous_approved and (
    new.workflow_status is distinct from 'Aprobado' or new.approved_amount is null
    or new.approved_amount not between 0.01 and 999999999999.99
    or round(new.approved_amount, 2) <> new.approved_amount
  ) then
    raise exception 'Captura un monto aprobado válido con la etiqueta Aprobado.';
  end if;

  return new;
end;
$$;

drop trigger if exists c8_validate_lead_amounts on public.c8_records;
create trigger c8_validate_lead_amounts before insert or update on public.c8_records
for each row execute function public.c8_validate_lead_amounts();

notify pgrst, 'reload schema';
commit;
