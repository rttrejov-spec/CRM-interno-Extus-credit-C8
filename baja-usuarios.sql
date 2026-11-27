begin;

alter table public.c8_profiles add column if not exists disabled_at timestamptz;

drop policy if exists c8_profile_active on public.c8_profiles;
create policy c8_profile_active on public.c8_profiles
as restrictive for select to authenticated using (disabled_at is null);

create or replace function public.c8_role() returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when requested.value is null then p.role
    when requested.value = any(coalesce(p.assigned_roles, array[p.role])) then requested.value
  end
  from public.c8_profiles p
  cross join lateral (
    select substring(current_setting('request.headers', true)::jsonb ->> 'x-client-info' from '^c8-role=(.*)$') as value
  ) requested
  where p.user_id = (select auth.uid())
    and p.disabled_at is null
    and not p.must_change_password
    and (p.password_changed_at is null or
      (auth.jwt()->>'iat')::numeric > floor(extract(epoch from p.password_changed_at)));
$$;

create or replace function public.c8_list_users()
returns table (user_id uuid, username text, assigned_roles text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.c8_role() is distinct from 'admin' then
    raise exception 'Se requiere el perfil Administrador.' using errcode = '42501';
  end if;
  return query
    select p.user_id, p.username, coalesce(p.assigned_roles, array[p.role])
    from public.c8_profiles p where p.disabled_at is null order by p.username nulls last, p.user_id;
end;
$$;

create or replace function public.c8_set_user_roles(p_user uuid, p_roles text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(816304020);
  if public.c8_role() is distinct from 'admin' then
    raise exception 'Se requiere el perfil Administrador.' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'Otro administrador debe modificar los perfiles de tu cuenta.';
  end if;
  if p_roles is null or cardinality(p_roles) not between 1 and 4
    or array_position(p_roles, null) is not null
    or not p_roles <@ array['agent','supervisor','consultant','admin']
    or cardinality(p_roles) <> (select count(distinct r) from unnest(p_roles) r) then
    raise exception 'Elige entre uno y cuatro perfiles diferentes.';
  end if;
  update public.c8_profiles set role = p_roles[1], assigned_roles = p_roles
  where user_id = p_user and disabled_at is null;
  if not found then raise exception 'La cuenta ya no está disponible.'; end if;
end;
$$;

create or replace function public.c8_disable_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(816304020);
  if public.c8_role() is distinct from 'admin' then
    raise exception 'Se requiere el perfil Administrador.' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'No puedes eliminar tu propia cuenta.' using errcode = '42501';
  end if;

  update public.c8_profiles set disabled_at = now()
  where user_id = p_user and disabled_at is null;
  if not found then
    raise exception 'La cuenta ya no está disponible.';
  end if;
end;
$$;

revoke all on function public.c8_disable_user(uuid) from public, anon;
grant execute on function public.c8_disable_user(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
