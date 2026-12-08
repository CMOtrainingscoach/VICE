-- Blog planning (concept/gepland/live), locatie en veilige CMS-sync. Draai na 20260330136427.

alter table app.blog_concepts
  add column if not exists cms_publish_status text not null default 'vice_only';

alter table app.blog_concepts
  drop constraint if exists blog_concepts_cms_publish_status_check;

alter table app.blog_concepts
  add constraint blog_concepts_cms_publish_status_check
  check (cms_publish_status in ('vice_only', 'draft', 'scheduled', 'live'));

alter table app.blog_concepts
  add column if not exists scheduled_publish_at timestamptz;

alter table app.blog_concepts
  add column if not exists post_location jsonb not null default '{}'::jsonb;

create or replace function app.mark_blog_concept_published(
  p_concept_id uuid,
  p_url text,
  p_post_id text,
  p_is_live boolean default true,
  p_provider text default null,
  p_cms_status text default null,
  p_scheduled_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
declare
  v_row app.blog_concepts;
  v_status text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into v_row from app.blog_concepts where id = p_concept_id for update;
  if v_row.id is null then raise exception 'Concept niet gevonden'; end if;
  if not app.has_capability(v_row.tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;

  v_status := coalesce(nullif(btrim(p_cms_status), ''), case
    when p_is_live then 'live'
    when p_scheduled_at is not null and p_scheduled_at > now() then 'scheduled'
    when coalesce(p_post_id, '') <> '' then 'draft'
    else v_row.cms_publish_status
  end);

  if v_status not in ('vice_only', 'draft', 'scheduled', 'live') then
    raise exception 'Ongeldige cms_publish_status';
  end if;

  update app.blog_concepts set
    published_url = coalesce(p_url, ''),
    published_post_id = coalesce(p_post_id, ''),
    published_at = case when v_status = 'live' then coalesce(published_at, now()) else published_at end,
    cms_provider = case
      when nullif(btrim(coalesce(p_provider, '')), '') in ('blogger', 'wordpress') then btrim(p_provider)
      else cms_provider
    end,
    cms_publish_status = case
      when v_status = 'vice_only' then cms_publish_status
      else v_status
    end,
    scheduled_publish_at = case
      when p_scheduled_at is not null then p_scheduled_at
      when v_status = 'live' then null
      else scheduled_publish_at
    end,
    updated_at = now(),
    updated_by = auth.uid()
  where id = p_concept_id
  returning * into v_row;

  return app._blog_concept_json(v_row);
end;
$$;

create or replace function app._blog_concept_json(p_row app.blog_concepts)
returns jsonb
language plpgsql
stable
security definer
set search_path = app, public, auth
as $$
declare
  v_visuals jsonb;
  v_selected jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id,
    'storagePath', v.storage_path,
    'mimeType', v.mime_type,
    'width', v.width,
    'height', v.height,
    'prompt', v.prompt,
    'styleSummary', v.style_summary,
    'altText', v.alt_text,
    'brandVersionNumber', v.brand_version_number,
    'basedOnTitle', v.based_on_title,
    'createdAt', v.created_at
  ) order by v.created_at desc), '[]'::jsonb)
  into v_visuals
  from app.blog_visuals v
  where v.concept_id = p_row.id;

  v_selected := null;
  if p_row.selected_visual_id is not null then
    select jsonb_build_object(
      'id', v.id,
      'storagePath', v.storage_path,
      'mimeType', v.mime_type,
      'width', v.width,
      'height', v.height,
      'prompt', v.prompt,
      'styleSummary', v.style_summary,
      'altText', v.alt_text,
      'brandVersionNumber', v.brand_version_number,
      'basedOnTitle', v.based_on_title,
      'createdAt', v.created_at
    )
    into v_selected
    from app.blog_visuals v
    where v.id = p_row.selected_visual_id;
  end if;

  return jsonb_build_object(
    'id', p_row.id,
    'tenantId', p_row.tenant_id,
    'mode', p_row.mode,
    'language', p_row.language,
    'lengthKey', p_row.length_key,
    'sourceText', p_row.source_text,
    'title', p_row.title,
    'bodyHtml', p_row.body_html,
    'bodyPlain', p_row.body_plain,
    'wordCount', p_row.word_count,
    'brandId', p_row.brand_id,
    'brandVersionNumber', p_row.brand_version_number,
    'brandVoiceSnapshot', p_row.brand_voice_snapshot,
    'brandVisualSnapshot', p_row.brand_visual_snapshot,
    'textAiBaseline', p_row.text_ai_baseline,
    'buyerPersonaId', p_row.buyer_persona_id,
    'brandCharacterId', p_row.brand_character_id,
    'selectedVisualId', p_row.selected_visual_id,
    'selectedVisual', v_selected,
    'visuals', v_visuals,
    'textJobStatus', p_row.text_job_status,
    'textJobError', p_row.text_job_error,
    'imageJobStatus', p_row.image_job_status,
    'imageJobError', p_row.image_job_error,
    'publishedUrl', nullif(p_row.published_url, ''),
    'publishedPostId', nullif(p_row.published_post_id, ''),
    'publishedAt', p_row.published_at,
    'cmsProvider', nullif(p_row.cms_provider, ''),
    'cmsPublishStatus', p_row.cms_publish_status,
    'scheduledPublishAt', p_row.scheduled_publish_at,
    'postLocation', coalesce(p_row.post_location, '{}'::jsonb),
    'createdAt', p_row.created_at,
    'updatedAt', p_row.updated_at
  );
end;
$$;

create or replace function app.save_blog_concept(
  p_concept_id uuid,
  p_expected timestamptz,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
declare
  v_row app.blog_concepts;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into v_row from app.blog_concepts where id = p_concept_id for update;
  if v_row.id is null then raise exception 'Concept niet gevonden'; end if;
  if not app.has_capability(v_row.tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;
  if p_expected is not null and v_row.updated_at <> p_expected then
    raise exception 'Dit concept is intussen gewijzigd. Vernieuw de pagina.';
  end if;

  update app.blog_concepts set
    mode = coalesce(p_patch->>'mode', mode),
    language = coalesce(p_patch->>'language', language),
    length_key = coalesce(p_patch->>'lengthKey', length_key),
    source_text = coalesce(p_patch->>'sourceText', source_text),
    title = coalesce(p_patch->>'title', title),
    body_html = coalesce(p_patch->>'bodyHtml', body_html),
    body_plain = coalesce(p_patch->>'bodyPlain', body_plain),
    word_count = coalesce((p_patch->>'wordCount')::integer, word_count),
    text_ai_baseline = case
      when p_patch ? 'textAiBaseline' then coalesce(p_patch->'textAiBaseline', '{}'::jsonb)
      else text_ai_baseline
    end,
    buyer_persona_id = case
      when p_patch ? 'buyerPersonaId' and p_patch->>'buyerPersonaId' is null then null
      when p_patch ? 'buyerPersonaId' then (p_patch->>'buyerPersonaId')::uuid
      else buyer_persona_id
    end,
    brand_character_id = case
      when p_patch ? 'brandCharacterId' and p_patch->>'brandCharacterId' is null then null
      when p_patch ? 'brandCharacterId' then (p_patch->>'brandCharacterId')::uuid
      else brand_character_id
    end,
    selected_visual_id = case
      when p_patch ? 'selectedVisualId' and p_patch->>'selectedVisualId' is null then null
      when p_patch ? 'selectedVisualId' then (p_patch->>'selectedVisualId')::uuid
      else selected_visual_id
    end,
    text_job_status = coalesce(p_patch->>'textJobStatus', text_job_status),
    text_job_error = coalesce(p_patch->>'textJobError', text_job_error),
    image_job_status = coalesce(p_patch->>'imageJobStatus', image_job_status),
    image_job_error = coalesce(p_patch->>'imageJobError', image_job_error),
    scheduled_publish_at = case
      when p_patch ? 'scheduledPublishAt' and p_patch->>'scheduledPublishAt' is null then null
      when p_patch ? 'scheduledPublishAt' then (p_patch->>'scheduledPublishAt')::timestamptz
      else scheduled_publish_at
    end,
    post_location = case
      when p_patch ? 'postLocation' then coalesce(p_patch->'postLocation', '{}'::jsonb)
      else post_location
    end,
    updated_at = now(),
    updated_by = auth.uid()
  where id = p_concept_id
  returning * into v_row;

  return app._blog_concept_json(v_row);
end;
$$;

create or replace function app.list_blog_concepts(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = app, public, auth
as $$
declare
  v_rows jsonb;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not app.has_capability(p_tenant_id, 'audit.edit') then raise exception 'Forbidden'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'title', nullif(c.title, ''),
    'sourceText', left(c.source_text, 120),
    'updatedAt', c.updated_at,
    'wordCount', c.word_count,
    'brandVersionNumber', c.brand_version_number,
    'publishedUrl', nullif(c.published_url, ''),
    'publishedPostId', nullif(c.published_post_id, ''),
    'publishedAt', c.published_at,
    'cmsPublishStatus', c.cms_publish_status,
    'scheduledPublishAt', c.scheduled_publish_at
  ) order by c.updated_at desc), '[]'::jsonb)
  into v_rows
  from app.blog_concepts c
  where c.tenant_id = p_tenant_id;
  return v_rows;
end;
$$;

revoke execute on function app.mark_blog_concept_published(uuid, text, text, boolean, text) from public, anon, authenticated;
grant execute on function app.mark_blog_concept_published(uuid, text, text, boolean, text, text, timestamptz) to authenticated;
grant execute on function app.save_blog_concept(uuid, timestamptz, jsonb) to authenticated;