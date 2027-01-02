-- Additive: optional free-text supplier and tariff on past bills.
alter table public.kwb_anno_luce_bills
  add column if not exists supplier text;

alter table public.kwb_anno_luce_bills
  add column if not exists tariff text;

comment on column public.kwb_anno_luce_bills.supplier is
  'Optional supplier name copied from the bill. Null when unknown.';

comment on column public.kwb_anno_luce_bills.tariff is
  'Optional tariff name copied from the bill. Null when unknown.';
