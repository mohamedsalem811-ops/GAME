import type { Pool } from 'pg';

/**
 * Tests that switch a driver on by hand also give them a signature on the current contract,
 * as the office does at registration: without one, a driver gets no orders.
 */
export async function signCurrentContract(pool: Pool, ...driverIds: string[]) {
  for (const id of driverIds) {
    await pool.query(
      `with v as (select coalesce((select (value->>'version')::int from app_settings where key = 'driver_contract'), 1) as version),
         p as (insert into photos (kind, uploaded_by, driver_id, storage_key, bytes, width, height)
               values ('signature', $1, $1, 'test-signature-' || gen_random_uuid(), 1, 1, 1) returning id)
       insert into driver_contracts (driver_id, version, text_ar, signature_photo_id)
       select $1, v.version, 'test', p.id from v, p`,
      [id],
    );
  }
}

/** The same for every driver at once, for the load test. */
export async function signCurrentContractForAll(pool: Pool) {
  await pool.query(
    `with v as (select coalesce((select (value->>'version')::int from app_settings where key = 'driver_contract'), 1) as version),
       d as (select id from users where role = 'driver'),
       p as (insert into photos (kind, uploaded_by, driver_id, storage_key, bytes, width, height)
             select 'signature', d.id, d.id, 'test-signature-' || d.id, 1, 1, 1 from d returning id, driver_id)
     insert into driver_contracts (driver_id, version, text_ar, signature_photo_id)
     select p.driver_id, v.version, 'test', p.id from v, p`,
  );
}
