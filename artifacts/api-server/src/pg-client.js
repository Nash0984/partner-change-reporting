import {Pool} from 'pg';

export function createPgQuery(connectionString) {
  if (!connectionString) {
    throw new Error('Neither NEON_DATABASE_URL nor DATABASE_URL is configured');
  }

  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  pool.on('error', error => {
    console.error(
      JSON.stringify({
        level: 'error',
        component: 'pg-pool',
        errorType: error instanceof Error ? error.name : 'UnknownError',
        message:
          error instanceof Error
            ? error.message
            : 'Idle PostgreSQL client error',
      }),
    );
  });

  const query = async (text, params = []) => {
    const result = await pool.query(text, params);
    return result.rows;
  };

  query.tx = async statements => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const results = [];
      for (const [text, params = []] of statements) {
        const res = await client.query(text, params);
        results.push(res.rows);
      }
      await client.query('COMMIT');
      return results;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  };

  query.close = () => pool.end();
  return query;
}
