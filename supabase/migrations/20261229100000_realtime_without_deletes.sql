-- Realtime does not apply row-level security to DELETE events.
alter publication supabase_realtime set (publish = 'insert, update');
