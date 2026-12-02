import mysql from 'mysql2/promise';

async function testConnection() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('DATABASE_URL environment variable is not set');
    process.exit(1);
  }

  try {
    console.log('Connecting to the database...');
    const connection = await mysql.createConnection({
      uri: dbUrl,
      ssl: dbUrl.includes('ssl=false') ? undefined : { rejectUnauthorized: true },
    });

    console.log('Connection succeeded');
    const [rows] = await connection.execute('SELECT 1 + 1 AS result');
    console.log('Database responded:', rows);
    await connection.end();
  } catch (error) {
    console.error('Connection failed');
    console.error(error instanceof Error ? error.message : 'unknown error');
    process.exit(1);
  }
}

testConnection();
