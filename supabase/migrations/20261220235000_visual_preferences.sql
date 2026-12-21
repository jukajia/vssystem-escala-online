-- Independent of company/store authorization and business data.
create table public.escala_visual_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mode text not null default 'default' check (mode in ('default','protan','deutan','tritan','mono')),
  high_contrast boolean not null default false,
  icons boolean not null default true
);
alter table public.escala_visual_preferences enable row level security;
revoke all on public.escala_visual_preferences from public, anon, authenticated;
grant select, insert, update on public.escala_visual_preferences to authenticated;
create policy visual_preferences_read on public.escala_visual_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
create policy visual_preferences_insert on public.escala_visual_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy visual_preferences_update on public.escala_visual_preferences
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
