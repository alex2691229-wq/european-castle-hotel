import mysql from 'mysql2/promise';

async function viewUsers() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('DATABASE_URL environment variable is not set');
    process.exit(1);
  }

  try {
    const connection = await mysql.createConnection({
      uri: dbUrl,
      ssl: dbUrl.includes('ssl=false') ? undefined : { rejectUnauthorized: true },
    });

    const [rows] = await connection.query('SELECT id, username, name, role, status FROM users;');
    console.log(JSON.stringify(rows, null, 2));
    await connection.end();
  } catch (error) {
    console.error('Failed to read users');
    console.error(error instanceof Error ? error.message : 'unknown error');
    process.exit(1);
  }
}

viewUsers();
