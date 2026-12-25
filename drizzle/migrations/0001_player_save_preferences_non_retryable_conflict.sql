CREATE OR REPLACE FUNCTION public.player_save_preferences(expected_revision bigint, value jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result bigint; begin
  if not public.player_session_allowed() then raise exception 'Player session revoked'; end if;
  if expected_revision = 0 then
    insert into public.player_preferences(user_id,preferences) values(auth.uid(),value) on conflict do nothing returning revision into result;
  else
    update public.player_preferences set preferences=value,revision=revision+1,updated_at=now()
      where user_id=auth.uid() and revision=expected_revision returning revision into result;
  end if;
  -- Never use SQLSTATE 40001 here: the Data API retries serialization failures forever and exhausts its pool.
  if result is null then raise sqlstate 'PT409' using message='Preferences revision conflict'; end if;
  return result;
end;
$function$;