drop function public.save_episode_script(uuid, text);

create function public.save_episode_script(
  episode_id uuid,
  script_text text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  membership_count integer;
  caller_org uuid;
  target_id uuid;
  target_org uuid;
  locked_at timestamptz;
  words text[];
  replacements text[];
  blocks boolean[];
  word_count integer;
  script_input text;
  script_len integer;
  pass integer;
  pos integer;
  word_index integer;
  word_text text;
  word_len integer;
  best_len integer;
  best_index integer;
  codepoint integer;
  boundary_blocked boolean;
  output text := '';
  pairs jsonb := '[]'::jsonb;
  matched_word text;
  matched_replacement text;
  pair jsonb;
begin
  if caller_id is null then
    raise exception 'not_authenticated';
  end if;

  select count(*) into membership_count
  from public.memberships
  where memberships.user_id = caller_id;

  if membership_count <> 1 then
    raise exception 'forbidden';
  end if;

  select memberships.organization_id into caller_org
  from public.memberships
  where memberships.user_id = caller_id;

  if caller_org is null then
    raise exception 'forbidden';
  end if;

  select episodes.id, episodes.organization_id, episodes.script_locked_at
    into target_id, target_org, locked_at
  from public.episodes
  where episodes.id = save_episode_script.episode_id;

  if target_id is null or target_org is distinct from caller_org then
    raise exception 'episode_not_found';
  end if;

  if locked_at is not null then
    raise exception 'script_locked';
  end if;

  select
    coalesce(array_agg(banned_words.word order by banned_words.id), '{}'),
    coalesce(array_agg(banned_words.replacement order by banned_words.id), '{}'),
    coalesce(
      array_agg(
        (banned_words.replacement is null or btrim(banned_words.replacement) = '')
        order by banned_words.id
      ),
      '{}'
    )
  into words, replacements, blocks
  from public.banned_words
  where banned_words.organization_id = caller_org;

  word_count := coalesce(array_length(words, 1), 0);
  script_input := save_episode_script.script_text;
  script_len := coalesce(char_length(script_input), 0);

  for pass in 1..2 loop
    pos := 1;
    if pass = 2 then
      output := '';
      pairs := '[]'::jsonb;
    end if;

    while pos <= script_len loop
      best_len := 0;
      best_index := 0;

      if word_count > 0 then
        for word_index in 1..word_count loop
          word_text := words[word_index];
          word_len := char_length(word_text);
          if word_text is null or word_len < 1 then
            continue;
          end if;
          if pos + word_len - 1 > script_len then
            continue;
          end if;
          if substr(script_input, pos, word_len) is distinct from word_text then
            continue;
          end if;

          boundary_blocked := false;
          if pos > 1 then
            codepoint := ascii(substr(script_input, pos - 1, 1));
            if codepoint between 48 and 57
              or codepoint between 65 and 90
              or codepoint between 97 and 122
              or codepoint = 39
              or codepoint = 95 then
              boundary_blocked := true;
            end if;
          end if;
          if not boundary_blocked and pos + word_len <= script_len then
            codepoint := ascii(substr(script_input, pos + word_len, 1));
            if codepoint between 48 and 57
              or codepoint between 65 and 90
              or codepoint between 97 and 122
              or codepoint = 39
              or codepoint = 95 then
              boundary_blocked := true;
            end if;
          end if;
          if boundary_blocked then
            continue;
          end if;

          if word_len > best_len then
            best_len := word_len;
            best_index := word_index;
          end if;
        end loop;
      end if;

      if pass = 1 then
        if best_index > 0 and blocks[best_index] then
          raise exception 'banned_word:%', words[best_index];
        end if;
        pos := pos + 1;
      elsif best_index > 0 and not blocks[best_index] then
        matched_word := words[best_index];
        matched_replacement := replacements[best_index];
        output := output || matched_replacement;
        if matched_replacement is distinct from matched_word then
          pair := jsonb_build_object(
            'word', matched_word,
            'replacement', matched_replacement
          );
          if not pairs @> jsonb_build_array(pair) then
            pairs := pairs || jsonb_build_array(pair);
          end if;
        end if;
        pos := pos + best_len;
      else
        output := output || substr(script_input, pos, 1);
        pos := pos + 1;
      end if;
    end loop;
  end loop;

  update public.episodes
  set script = output
  where episodes.id = target_id;

  return jsonb_build_object('script', output, 'replacements', pairs);
end;
$$;

revoke all on function public.save_episode_script(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.save_episode_script(uuid, text) to authenticated;
