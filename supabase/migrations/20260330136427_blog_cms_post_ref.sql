-- Blog CMS-postreferentie (concept + live) en interne links. Draai na 20260330136426.

alter table app.blog_concepts
  add column if not exists cms_provider text;

alter table app.blog_concepts
  drop constraint if exists blog_concepts_cms_provider_check;

alter table app.blog_concepts
  add constraint blog_concepts_cms_provider_check
  check (cms_provider is null or cms_provider in ('blogger', 'wordpress'));

create or replace function app.mark_blog_concept_published(
  p_concept_id uuid,
  p_url text,
  p_post_id text,
  p_is_live boolean default true,
  p_provider text default null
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

  update app.blog_concepts set
    published_url = coalesce(p_url, ''),
    published_post_id = coalesce(p_post_id, ''),
    published_at = case when p_is_live then now() else published_at end,
    cms_provider = case
      when nullif(btrim(coalesce(p_provider, '')), '') in ('blogger', 'wordpress') then btrim(p_provider)
      else cms_provider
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
    'createdAt', p_row.created_at,
    'updatedAt', p_row.updated_at
  );
end;
$$;

revoke execute on function app.mark_blog_concept_published(uuid, text, text) from public, anon, authenticated;
grant execute on function app.mark_blog_concept_published(uuid, text, text, boolean, text) to authenticated;