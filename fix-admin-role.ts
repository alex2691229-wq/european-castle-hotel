import mysql from 'mysql2/promise';

async function fix() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('DATABASE_URL environment variable is not set');
    process.exit(1);
  }

  const connection = await mysql.createConnection({
    uri: dbUrl,
    ssl: dbUrl.includes('ssl=false') ? undefined : { rejectUnauthorized: true },
  });

  const username = process.env.ADMIN_USERNAME || 'admin';
  await connection.query(
    "UPDATE users SET role = 'admin' WHERE username = ?",
    [username]
  );

  console.log('Admin role updated');
  await connection.end();
}

fix().catch(error => {
  console.error(error instanceof Error ? error.message : 'unknown error');
  process.exit(1);
});
