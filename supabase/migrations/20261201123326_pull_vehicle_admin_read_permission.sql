-- A função admin-users consulta a placa com o cliente de serviço após validar ADMIN_USERS.
-- Liberar somente leitura: a autorização dos usuários e as políticas RLS permanecem vigentes.
grant select on table public.pull_vehicles to service_role;
