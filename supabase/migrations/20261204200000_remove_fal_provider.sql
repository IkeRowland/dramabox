-- Fal is no longer a built-in provider. Catalog rows that pointed at it keep
-- their id and lose the provider link so task routes stay valid.

update public.model_catalog
set provider_id = null
where provider_id = 'fal';

delete from public.provider_credentials
where provider_id = 'fal';

delete from public.providers
where id = 'fal';
