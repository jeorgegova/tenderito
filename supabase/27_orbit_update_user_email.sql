-- ==============================================================================
-- TENDERITO · Migración 27: Función para actualizar el correo de inicio de sesión
-- de usuarios (Tenderos y Clientes) desde Orbit Manager (Superadmin)
-- ==============================================================================

create or replace function public.orbit_update_user_email(
  p_user_id uuid,
  p_new_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_clean_email text := lower(trim(p_new_email));
  v_existing_id uuid;
begin
  -- 1. Validar que quien invoca la función sea un superadministrador de soporte
  if not public.is_support_admin() then
    raise exception 'No autorizado: se requiere rol support_superadmin';
  end if;

  -- 2. Validar formato de email
  if v_clean_email = '' or v_clean_email not like '%@%.%' then
    raise exception 'El correo electrónico ingresado no es válido';
  end if;

  -- 3. Verificar si el nuevo email ya está en uso por otro usuario distinto
  select id into v_existing_id
  from auth.users
  where lower(email) = v_clean_email
    and id <> p_user_id
  limit 1;

  if v_existing_id is not null then
    raise exception 'Ya existe otro usuario registrado con el correo "%"', v_clean_email;
  end if;

  -- 4. Actualizar tabla auth.users
  update auth.users
  set email = v_clean_email,
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', v_clean_email),
      updated_at = now()
  where id = p_user_id;

  if not found then
    raise exception 'No se encontró el usuario en auth.users con ID %', p_user_id;
  end if;

  -- 5. Actualizar identidades en auth.identities si existen
  update auth.identities
  set identity_data = jsonb_set(coalesce(identity_data, '{}'::jsonb), '{email}', to_jsonb(v_clean_email)),
      updated_at = now()
  where user_id = p_user_id;

  -- 6. Si el usuario corresponde a un cliente con perfil en public.customers, sincronizar
  update public.customers
  set email = v_clean_email
  where user_id = p_user_id;

  -- 7. Registrar en el log de auditoría de soporte si la tabla existe
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'support_audit_logs') then
    insert into public.support_audit_logs (
      admin_user_id,
      action,
      target_table,
      target_id,
      details
    ) values (
      auth.uid(),
      'UPDATE_USER_EMAIL',
      'auth.users',
      p_user_id::text,
      jsonb_build_object('new_email', v_clean_email)
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'email', v_clean_email
  );
end;
$$;

revoke all on function public.orbit_update_user_email(uuid, text) from public;
grant execute on function public.orbit_update_user_email(uuid, text) to authenticated;
