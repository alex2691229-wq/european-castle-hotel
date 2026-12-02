import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

async function fix() {
  const dbUrl = process.env.DATABASE_URL;
  const password = process.env.ADMIN_PASSWORD;
  if (!dbUrl) {
    console.error('DATABASE_URL environment variable is not set');
    process.exit(1);
  }
  if (!password) {
    console.error('ADMIN_PASSWORD environment variable is not set');
    process.exit(1);
  }

  const connection = await mysql.createConnection({
    uri: dbUrl,
    ssl: dbUrl.includes('ssl=false') ? undefined : { rejectUnauthorized: true },
  });

  const hash = await bcrypt.hash(password, 10);
  const username = process.env.ADMIN_USERNAME || 'admin';
  await connection.query(
    'UPDATE users SET passwordHash = ? WHERE username = ?',
    [hash, username]
  );

  console.log('Admin password updated from ADMIN_PASSWORD');
  await connection.end();
}

fix().catch(error => {
  console.error(error instanceof Error ? error.message : 'unknown error');
  process.exit(1);
});
