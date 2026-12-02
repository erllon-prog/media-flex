-- Média Flex v10: manutenção do carro.
-- Rode uma vez no SQL Editor do Supabase (mesmo projeto do app de contas).
--
-- manut_itens : o que acompanhar e de quanto em quanto tempo (óleo a cada 10.000 km ou 12 meses, etc.)
-- manutencoes : cada serviço feito (data, KM do painel, valor, oficina). Pode ser de um item ou avulso.

create table if not exists public.manut_itens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome        text not null check (char_length(nome) between 1 and 60),
  km_intervalo    integer check (km_intervalo is null or km_intervalo > 0),
  meses_intervalo integer check (meses_intervalo is null or meses_intervalo > 0),
  criado_em   timestamptz not null default now(),
  check (km_intervalo is not null or meses_intervalo is not null)
);
create index if not exists manut_itens_user on public.manut_itens (user_id);

create table if not exists public.manutencoes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_id     uuid references public.manut_itens(id) on delete set null,
  nome        text not null check (char_length(nome) between 1 and 60),
  data        date not null default current_date,
  km          integer check (km is null or km >= 0),
  valor       numeric(10,2) check (valor is null or valor >= 0),
  local       text check (local is null or char_length(local) <= 80),
  obs         text check (obs is null or char_length(obs) <= 300),
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists manutencoes_user_data on public.manutencoes (user_id, data);
create index if not exists manutencoes_item on public.manutencoes (item_id);

alter table public.manut_itens enable row level security;
alter table public.manutencoes enable row level security;

grant select, insert, update, delete on table public.manut_itens to authenticated;
grant select, insert, update, delete on table public.manutencoes to authenticated;
revoke all on table public.manut_itens from anon;
revoke all on table public.manutencoes from anon;

drop policy if exists "mitem_select_own" on public.manut_itens;
drop policy if exists "mitem_insert_own" on public.manut_itens;
drop policy if exists "mitem_update_own" on public.manut_itens;
drop policy if exists "mitem_delete_own" on public.manut_itens;
create policy "mitem_select_own" on public.manut_itens for select to authenticated using (user_id = auth.uid());
create policy "mitem_insert_own" on public.manut_itens for insert to authenticated with check (user_id = auth.uid());
create policy "mitem_update_own" on public.manut_itens for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "mitem_delete_own" on public.manut_itens for delete to authenticated using (user_id = auth.uid());

drop policy if exists "manut_select_own" on public.manutencoes;
drop policy if exists "manut_insert_own" on public.manutencoes;
drop policy if exists "manut_update_own" on public.manutencoes;
drop policy if exists "manut_delete_own" on public.manutencoes;
create policy "manut_select_own" on public.manutencoes for select to authenticated using (user_id = auth.uid());
-- o item_id, quando informado, precisa ser do próprio usuário
create policy "manut_insert_own" on public.manutencoes for insert to authenticated
  with check (user_id = auth.uid() and (item_id is null or exists (select 1 from public.manut_itens i where i.id = item_id and i.user_id = auth.uid())));
create policy "manut_update_own" on public.manutencoes for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and (item_id is null or exists (select 1 from public.manut_itens i where i.id = item_id and i.user_id = auth.uid())));
create policy "manut_delete_own" on public.manutencoes for delete to authenticated using (user_id = auth.uid());
