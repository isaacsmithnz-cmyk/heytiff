-- THE SERVICE RATE (Isaac, 30 November 2026: "should be able to override
-- both options", then "Yes, build it" to the Quoting mock).
--
-- Quoting has an install rate (charge_out_cents) and now a service rate. A
-- job is charged by its ServiceM8 category: Service and Maintenance at this
-- rate, everything else at install's. Empty follows the Rate Calculator's
-- service rate, else the install rate, so nothing changes for a business
-- until it has one.
--
-- SAFE TO APPLY BEFORE THE PR MERGES: one new nullable column. Apply BEFORE
-- the code deploys: the Quoting page's save writes it.

alter table public.quote_settings add column if not exists service_rate_cents integer;

comment on column public.quote_settings.service_rate_cents is
  'The service charge-out rate, cents an hour; null: the Rate Calculator''s service rate, else the install rate.';
