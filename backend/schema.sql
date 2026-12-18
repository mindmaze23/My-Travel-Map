create table public.travel_sync_albums (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create table public.travel_sync_photos (
  album_id uuid not null references public.travel_sync_albums(id),
  id uuid not null,
  version text not null check (version ~ '^[0-9]{13}-[0-9a-f]{16}$'),
  bytes integer not null check (bytes > 0),
  primary key (album_id,id)
);
alter table public.travel_sync_albums enable row level security;
alter table public.travel_sync_photos enable row level security;
revoke all on public.travel_sync_albums,public.travel_sync_photos from anon, authenticated;
grant select,insert,update,delete on public.travel_sync_albums,public.travel_sync_photos to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('travel-sync','travel-sync',false,12582912,array['application/octet-stream']);
create function public.travel_sync_commit(p_album uuid,p_id uuid,p_version text,p_bytes integer)
returns jsonb language plpgsql set search_path = '' as $$
declare
  old_version text;
  old_bytes integer;
  total bigint;
begin
  perform 1 from public.travel_sync_albums where id=p_album for update;
  select version,bytes into old_version,old_bytes from public.travel_sync_photos where album_id=p_album and id=p_id;
  if old_version is not null and old_version >= p_version then
    return jsonb_build_object('status','exists','version',old_version);
  end if;
  select coalesce(sum(bytes),0) into total from public.travel_sync_photos where album_id=p_album;
  if total-coalesce(old_bytes,0)+p_bytes > 800*1024*1024 then
    return jsonb_build_object('status','quota');
  end if;
  insert into public.travel_sync_photos(album_id,id,version,bytes) values(p_album,p_id,p_version,p_bytes)
    on conflict(album_id,id) do update set version=excluded.version,bytes=excluded.bytes;
  return jsonb_build_object('status','ok','previous',old_version);
end;
$$;
revoke all on function public.travel_sync_commit(uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.travel_sync_commit(uuid,uuid,text,integer) to service_role;
