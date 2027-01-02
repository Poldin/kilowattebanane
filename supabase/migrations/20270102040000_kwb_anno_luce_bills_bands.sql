alter table public.kwb_anno_luce_bills
  add column if not exists bands jsonb;

alter table public.kwb_anno_luce_bills
  drop constraint if exists kwb_anno_luce_bills_bands_object;

alter table public.kwb_anno_luce_bills
  add constraint kwb_anno_luce_bills_bands_object
  check (bands is null or jsonb_typeof(bands) = 'object');
