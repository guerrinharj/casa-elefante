-- A ordem do array define a reprodução. Listas vazias usam audio_url.
alter table public.performances
    add column audio_tracks jsonb not null default '[]'::jsonb
    constraint performances_audio_tracks_array check (jsonb_typeof(audio_tracks) = 'array');
