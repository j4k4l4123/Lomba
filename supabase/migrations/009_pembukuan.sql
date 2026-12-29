-- Jurnal berpasangan untuk faktur pembelian, pelunasan dan penerimaan penjualan.
begin;
create table if not exists public.book_entries (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('invoice','payment','sale')),
  source_id uuid not null,
  reference text not null,
  document text not null check (length(btrim(document)) between 1 and 100),
  recorded_by text not null check (length(btrim(recorded_by)) between 1 and 100),
  posted_on date not null,
  created_at timestamptz not null default now(),
  amount numeric(14,2) not null check (amount>0),
  debit text generated always as (case kind when 'invoice' then 'Pembelian bahan' when 'payment' then 'Utang usaha' else 'Kas' end) stored,
  credit text generated always as (case kind when 'invoice' then 'Utang usaha' when 'payment' then 'Kas' else 'Penjualan' end) stored,
  unique (kind,source_id)
);
create index if not exists book_entries_period on public.book_entries(posted_on desc,id desc);
alter table public.book_entries enable row level security;
revoke all on public.book_entries from public,anon,authenticated,service_role;

create or replace function public.post_book_entry(p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  op text := p_input->>'kind';
  source uuid := (p_input->>'source_id')::uuid;
  day date := (p_input->>'posted_on')::date;
  total numeric;
  earliest date;
  label text;
  row_entry public.book_entries;
begin
  if op='sale' then
    select t.order_date, coalesce(m.name,'Penjualan') || ' · ' || t.portions || ' porsi · ' || left(t.id::text,8)
    into earliest,label from public.sales_transactions t left join public.menus m on t.menu_id=m.id
    where t.id=source for update of t;
    total := (p_input->>'amount')::numeric;
  elsif op='invoice' then
    select (d.reviewed_at at time zone 'Asia/Jakarta')::date,d.po_reference || ' · ' || d.supplier_name,d.total_estimated_amount
    into earliest,label,total from public.draft_purchase_orders d
    where d.id=source and d.status='approved' and jsonb_array_length(d.items)>0 for update;
  elsif op='payment' then
    select e.posted_on,e.reference,e.amount into earliest,label,total from public.book_entries e
    where e.kind='invoice' and e.source_id=source for update;
  end if;
  if earliest is null or label is null then raise exception 'Source not ready' using errcode='P0001'; end if;
  if day is null or day < earliest or day > (now() at time zone 'Asia/Jakarta')::date
    or total is null or total<=0 or total<>round(total,2) then
    raise exception 'Invalid date or amount' using errcode='22023';
  end if;
  insert into public.book_entries(kind,source_id,reference,document,recorded_by,posted_on,amount)
    values(op,source,label,btrim(p_input->>'document'),btrim(p_input->>'recorded_by'),day,total)
    returning * into row_entry;

  -- Only a confirmed invoice contributes actual purchase prices.
  if op='invoice' then
    insert into public.ingredient_price_history(ingredient_id,supplier_id,unit_price,recorded_at)
      select i.id,s.id,line.unit_price,day
      from public.draft_purchase_orders d
      cross join lateral jsonb_to_recordset(d.items) line(ingredient_id uuid, unit_price numeric)
      join public.ingredients i on i.id=line.ingredient_id
      left join public.suppliers s on s.id=d.supplier_id
      where d.id=source;
  end if;
  return to_jsonb(row_entry);
end;
$$;

create or replace function public.book_overview(p_month date)
returns jsonb language sql stable security definer set search_path='' as $$
  with bounds as (
    select date_trunc('month',p_month::timestamp)::date as start_date,
      (date_trunc('month',p_month::timestamp)+interval '1 month')::date as end_date,
      (now() at time zone 'Asia/Jakarta')::date as today
  ), entries as (
    select e.* from public.book_entries e,bounds b
    where e.posted_on >= b.start_date and e.posted_on < b.end_date
  ), purchases as (
    select d.id, d.po_reference || ' · ' || d.supplier_name as label,
      d.total_estimated_amount as amount,
      case when bill.id is null then 'invoice' else 'payment' end as kind,
      coalesce(bill.posted_on,(d.reviewed_at at time zone 'Asia/Jakarta')::date) as earliest,
      bill.document as invoice_number
    from public.draft_purchase_orders d
    left join public.book_entries bill on bill.source_id=d.id and bill.kind='invoice'
    left join public.book_entries paid on paid.source_id=d.id and paid.kind='payment'
    where d.status='approved' and d.reviewed_at is not null and jsonb_array_length(d.items)>0
      and d.total_estimated_amount>0 and paid.id is null
  ), sales as (
    select t.id,coalesce(m.name,'Penjualan') || ' · ' || t.portions || ' porsi · ' || left(t.id::text,8) as label,
      t.order_date as earliest, 'sale' as kind
    from public.sales_transactions t left join public.menus m on t.menu_id=m.id cross join bounds b
    where t.order_date>=b.start_date and t.order_date<b.end_date and t.order_date<=b.today
      and not exists(select 1 from public.book_entries e where e.source_id=t.id and e.kind='sale')
  )
  select jsonb_build_object('today',today,
    'cash_in',coalesce((select sum(amount) from entries where kind='sale'),0),
    'cash_out',coalesce((select sum(amount) from entries where kind='payment'),0),
    'outstanding',coalesce((select sum(amount) from purchases where kind='payment'),0),
    'entries',coalesce((select jsonb_agg(e order by e.posted_on desc,e.id desc) from entries e),'[]'::jsonb),
    'purchases',coalesce((select jsonb_agg(p order by p.earliest,p.label) from purchases p),'[]'::jsonb),
    'sales',coalesce((select jsonb_agg(s order by s.earliest desc,s.label) from sales s),'[]'::jsonb))
    from bounds;
$$;
revoke all on function public.post_book_entry(jsonb),public.book_overview(date) from public,anon,authenticated;
grant execute on function public.post_book_entry(jsonb),public.book_overview(date) to service_role;
commit;
