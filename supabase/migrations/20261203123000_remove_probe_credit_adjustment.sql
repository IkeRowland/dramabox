-- The operator-reference proof posted one sandbox void on the owner organization.
-- That row changed the ledger sum the job test still expects to be the opening grant.
-- Remove that probe. The retry check posts on another organization after this.

delete from public.audit_events
where action = 'credit.adjust'
  and summary like '%Story 1.19 duplicate void proof%';

delete from public.ledger_entries
where operator_reference = 'story-1-19-void-retry';
