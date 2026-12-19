// A query function over an in-process PGlite database, shaped like the production query: q(text, params),
// q.tx(statements) and q.pool for Better Auth.
export function createPgliteQuery(db) {
  const query = async (text, params = []) =>
    (await db.query(text, params)).rows;
  query.tx = statements =>
    db.transaction(async tx => {
      const output = [];
      for (const [text, params] of statements)
        output.push((await tx.query(text, params)).rows);
      return output;
    });
  query.pool = {
    query: (text, params) => db.query(text, params),
    connect: async () => ({
      query: (text, params) => db.query(text, params),
      release: () => {},
    }),
    end: async () => {},
    on: () => {},
  };
  return query;
}
