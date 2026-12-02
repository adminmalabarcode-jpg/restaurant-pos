-- Must run on its own, before 0010: a new enum value cannot be used in the same transaction.
alter type public.payment_method add value if not exists 'credit';
