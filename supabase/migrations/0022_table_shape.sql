-- How each dine-in table is drawn on the Tables screen.
-- auto: round up to 4 seats, a long table for more.
alter table public.dining_tables
  add column if not exists shape text not null default 'auto'
    check (shape in ('auto', 'round', 'square', 'rect'));
