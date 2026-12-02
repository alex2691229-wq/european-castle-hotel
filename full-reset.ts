import mysql from 'mysql2/promise';

async function fullReset() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('DATABASE_URL environment variable is not set');
    process.exit(1);
  }

  console.error('This script used to drop and recreate the database. It is disabled so it cannot change schema.');
  process.exit(1);
}

fullReset();
