-- Website editor: CMS setup, layout drafts, Blogger theme reference. Draai na 36425.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'website-editor',
  'website-editor',
  false,
  5242880,
  array['text/xml', 'application/xml', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists app.tenant_website_editor_settings (
  tenant_id uuid primary key references app.tenants (id) on delete cascade,
  cms text check (cms is null or cms in ('blogger', 'wordpress')),
  wp_builder text check (wp_builder is null or wp_builder in ('avada', 'elementor')),
  blogger_theme_path text not null default '',
  blogger_theme_name text not null default '',
  theme_summary jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
);

create table if not exists app.tenant_website_layouts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete cascade,
  name text not null default 'Homepage',
  slug text not null default 'homepage',
  status text not null default 'draft' check (status in ('draft', 'published')),
  cms text check (cms is null or cms in ('blogger', 'wordpress')),
  wp_builder text check (wp_builder is null or wp_builder in ('avada', 'elementor')),
  document jsonb not null default '{"version":1,"root":[]}'::jsonb,
  ai_proposal_at timestamptz,
  remote_ref text not null default '',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, slug)
);

create index tenant_website_layouts_tenant_idx on app.tenant_website_layouts (tenant_id, updated_at desc);

alter table app.tenant_website_editor_settings enable row level security;
alter table app.tenant_website_layouts enable row level security;

create or replace function app.get_website_editor_settings(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
declare
  v_row app.tenant_website_editor_settings;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;

  select * into v_row from app.tenant_website_editor_settings where tenant_id = p_tenant_id;
  if not found then
    return jsonb_build_object(
      'cms', null,
      'wpBuilder', null,
      'bloggerThemePath', '',
      'bloggerThemeName', '',
      'themeSummary', '{}'::jsonb,
      'updatedAt', null
    );
  end if;

  return jsonb_build_object(
    'cms', v_row.cms,
    'wpBuilder', v_row.wp_builder,
    'bloggerThemePath', coalesce(v_row.blogger_theme_path, ''),
    'bloggerThemeName', coalesce(v_row.blogger_theme_name, ''),
    'themeSummary', coalesce(v_row.theme_summary, '{}'::jsonb),
    'updatedAt', v_row.updated_at
  );
end;
$$;

create or replace function app.save_website_editor_settings(
  p_tenant_id uuid,
  p_cms text,
  p_wp_builder text,
  p_blogger_theme_path text default null,
  p_blogger_theme_name text default null,
  p_theme_summary jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
declare
  v_cms text := nullif(btrim(coalesce(p_cms, '')), '');
  v_builder text := nullif(btrim(coalesce(p_wp_builder, '')), '');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;

  if v_cms is not null and v_cms not in ('blogger', 'wordpress') then
    raise exception 'Ongeldige CMS-keuze';
  end if;
  if v_builder is not null and v_builder not in ('avada', 'elementor') then
    raise exception 'Ongeldige page builder';
  end if;
  if v_cms is distinct from 'wordpress' then
    v_builder := null;
  end if;

  insert into app.tenant_website_editor_settings (
    tenant_id, cms, wp_builder, blogger_theme_path, blogger_theme_name, theme_summary, updated_at, updated_by
  ) values (
    p_tenant_id,
    v_cms,
    v_builder,
    coalesce(left(btrim(p_blogger_theme_path), 500), ''),
    coalesce(left(btrim(p_blogger_theme_name), 200), ''),
    coalesce(p_theme_summary, '{}'::jsonb),
    now(),
    auth.uid()
  )
  on conflict (tenant_id) do update set
    cms = excluded.cms,
    wp_builder = excluded.wp_builder,
    blogger_theme_path = case
      when p_blogger_theme_path is not null then excluded.blogger_theme_path
      else app.tenant_website_editor_settings.blogger_theme_path
    end,
    blogger_theme_name = case
      when p_blogger_theme_name is not null then excluded.blogger_theme_name
      else app.tenant_website_editor_settings.blogger_theme_name
    end,
    theme_summary = case
      when p_theme_summary is not null then excluded.theme_summary
      else app.tenant_website_editor_settings.theme_summary
    end,
    updated_at = now(),
    updated_by = auth.uid();

  return app.get_website_editor_settings(p_tenant_id);
end;
$$;

create or replace function app.list_website_layouts(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', l.id,
          'name', l.name,
          'slug', l.slug,
          'status', l.status,
          'cms', l.cms,
          'wpBuilder', l.wp_builder,
          'remoteRef', l.remote_ref,
          'publishedAt', l.published_at,
          'updatedAt', l.updated_at,
          'aiProposalAt', l.ai_proposal_at
        )
        order by l.updated_at desc
      )
      from app.tenant_website_layouts l
      where l.tenant_id = p_tenant_id
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function app.get_website_layout(p_tenant_id uuid, p_layout_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
declare
  v_row app.tenant_website_layouts;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;

  select * into v_row
  from app.tenant_website_layouts
  where tenant_id = p_tenant_id and id = p_layout_id;

  if not found then raise exception 'Layout niet gevonden'; end if;

  return jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'slug', v_row.slug,
    'status', v_row.status,
    'cms', v_row.cms,
    'wpBuilder', v_row.wp_builder,
    'document', v_row.document,
    'remoteRef', v_row.remote_ref,
    'publishedAt', v_row.published_at,
    'updatedAt', v_row.updated_at,
    'aiProposalAt', v_row.ai_proposal_at
  );
end;
$$;

create or replace function app.save_website_layout(
  p_tenant_id uuid,
  p_layout_id uuid,
  p_name text,
  p_slug text,
  p_document jsonb,
  p_cms text,
  p_wp_builder text,
  p_mark_ai boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
declare
  v_id uuid;
  v_slug text := lower(regexp_replace(btrim(coalesce(p_slug, 'homepage')), '[^a-z0-9\-]+', '-', 'g'));
  v_name text := left(btrim(coalesce(p_name, 'Layout')), 120);
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;
  if v_name = '' then raise exception 'Naam is verplicht'; end if;
  if v_slug = '' or v_slug = '-' then v_slug := 'homepage'; end if;
  if p_document is null or jsonb_typeof(p_document) <> 'object' then
    raise exception 'Ongeldig layout-document';
  end if;

  if p_layout_id is null then
    insert into app.tenant_website_layouts (
      tenant_id, name, slug, document, cms, wp_builder, ai_proposal_at
    ) values (
      p_tenant_id,
      v_name,
      v_slug,
      p_document,
      nullif(btrim(coalesce(p_cms, '')), ''),
      nullif(btrim(coalesce(p_wp_builder, '')), ''),
      case when coalesce(p_mark_ai, false) then now() else null end
    )
    returning id into v_id;
  else
    update app.tenant_website_layouts
    set
      name = v_name,
      slug = v_slug,
      document = p_document,
      cms = nullif(btrim(coalesce(p_cms, '')), ''),
      wp_builder = nullif(btrim(coalesce(p_wp_builder, '')), ''),
      ai_proposal_at = case when coalesce(p_mark_ai, false) then now() else ai_proposal_at end,
      updated_at = now()
    where tenant_id = p_tenant_id and id = p_layout_id
    returning id into v_id;
    if v_id is null then raise exception 'Layout niet gevonden'; end if;
  end if;

  return app.get_website_layout(p_tenant_id, v_id);
end;
$$;

create or replace function app.mark_website_layout_published(
  p_tenant_id uuid,
  p_layout_id uuid,
  p_remote_ref text
)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;

  update app.tenant_website_layouts
  set
    status = 'published',
    remote_ref = coalesce(left(btrim(p_remote_ref), 120), ''),
    published_at = now(),
    updated_at = now()
  where tenant_id = p_tenant_id and id = p_layout_id;

  if not found then raise exception 'Layout niet gevonden'; end if;

  return app.get_website_layout(p_tenant_id, p_layout_id);
end;
$$;

create or replace function app.delete_website_layout(p_tenant_id uuid, p_layout_id uuid)
returns void
language plpgsql
security definer
set search_path = app, public, auth
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;

  delete from app.tenant_website_layouts
  where tenant_id = p_tenant_id and id = p_layout_id;

  if not found then raise exception 'Layout niet gevonden'; end if;
end;
$$;

revoke all on table app.tenant_website_editor_settings from public, anon, authenticated;
revoke all on table app.tenant_website_layouts from public, anon, authenticated;

grant select, insert, update, delete on app.tenant_website_editor_settings to service_role;
grant select, insert, update, delete on app.tenant_website_layouts to service_role;

grant execute on function app.get_website_editor_settings(uuid) to authenticated;
grant execute on function app.save_website_editor_settings(uuid, text, text, text, text, jsonb) to authenticated;
grant execute on function app.list_website_layouts(uuid) to authenticated;
grant execute on function app.get_website_layout(uuid, uuid) to authenticated;
grant execute on function app.save_website_layout(uuid, uuid, text, text, jsonb, text, text, boolean) to authenticated;
grant execute on function app.mark_website_layout_published(uuid, uuid, text) to authenticated;
grant execute on function app.delete_website_layout(uuid, uuid) to authenticated;
