import mysql from 'mysql2/promise';

let ensurePromise: Promise<void> | null = null;

function connectionConfig() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not set');
  }
  const url = new URL(databaseUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 4000),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, '').split('?')[0],
    ssl: url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.searchParams.get('ssl') === 'false'
      ? undefined
      : { rejectUnauthorized: false },
  };
}

async function columnExists(conn: mysql.Connection, table: string, column: string): Promise<boolean> {
  const [rows] = await conn.execute(
    `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return Number((rows as Array<{ c: number }>)[0]?.c || 0) > 0;
}

async function indexExists(conn: mysql.Connection, table: string, indexName: string): Promise<boolean> {
  const [rows] = await conn.execute(
    `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName],
  );
  return Number((rows as Array<{ c: number }>)[0]?.c || 0) > 0;
}

async function tableExists(conn: mysql.Connection, table: string): Promise<boolean> {
  const [rows] = await conn.execute(
    `SELECT COUNT(*) AS c FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table],
  );
  return Number((rows as Array<{ c: number }>)[0]?.c || 0) > 0;
}

async function addColumnIfMissing(
  conn: mysql.Connection,
  table: string,
  column: string,
  definition: string,
) {
  if (!(await tableExists(conn, table))) return;
  if (await columnExists(conn, table, column)) return;
  await conn.execute(`ALTER TABLE \`${table}\` ADD COLUMN ${definition}`);
}

async function runEnsure() {
  if (!process.env.DATABASE_URL) {
    console.warn('[Schema] DATABASE_URL missing, skip schema ensure');
    return;
  }

  const conn = await mysql.createConnection(connectionConfig());
  try {
    if (await tableExists(conn, 'bookings')) {
      await conn.execute(
        "ALTER TABLE `bookings` MODIFY COLUMN `status` enum('pending','pending_confirmation','confirmed','pending_payment','paid','cash_on_site','checked_in','completed','cancelled','refunded','expired') NOT NULL DEFAULT 'pending'",
      );
      const paymentStatusAdded = !(await columnExists(conn, 'bookings', 'paymentStatus'));
      await addColumnIfMissing(conn, 'bookings', 'paymentStatus', "`paymentStatus` enum('pending_payment','paid','cancelled','refunded','expired') DEFAULT 'pending_payment'");
      await addColumnIfMissing(conn, 'bookings', 'bookingMode', "`bookingMode` enum('overnight','rest') NOT NULL DEFAULT 'overnight'");
      await addColumnIfMissing(conn, 'bookings', 'restHours', '`restHours` int NULL');
      await addColumnIfMissing(conn, 'bookings', 'source', "`source` enum('website','line','ota','manual') NOT NULL DEFAULT 'website'");
      await addColumnIfMissing(conn, 'bookings', 'arrivalTime', '`arrivalTime` varchar(32) NULL');
      await addColumnIfMissing(conn, 'bookings', 'quantity', '`quantity` int NOT NULL DEFAULT 1');
      await addColumnIfMissing(conn, 'bookings', 'confirmationCode', '`confirmationCode` varchar(32) NULL');
      await addColumnIfMissing(conn, 'bookings', 'linePayTransactionId', '`linePayTransactionId` varchar(64) NULL');
      await addColumnIfMissing(conn, 'bookings', 'linePayOrderId', '`linePayOrderId` varchar(64) NULL');
      await addColumnIfMissing(conn, 'bookings', 'expiresAt', '`expiresAt` timestamp NULL');
      await addColumnIfMissing(conn, 'bookings', 'checkoutToken', '`checkoutToken` varchar(64) NULL');

      if (paymentStatusAdded) {
        await conn.execute(`
          UPDATE bookings SET paymentStatus = CASE
            WHEN status IN ('paid', 'completed', 'cash_on_site', 'confirmed') THEN 'paid'
            WHEN status = 'cancelled' THEN 'cancelled'
            WHEN status = 'refunded' THEN 'refunded'
            WHEN status = 'expired' THEN 'expired'
            ELSE 'pending_payment'
          END
        `);
      }
    }

    if (await tableExists(conn, 'room_types')) {
      if (await columnExists(conn, 'room_types', 'nameEn') && !(await columnExists(conn, 'room_types', 'name_en'))) {
        await conn.execute('ALTER TABLE `room_types` CHANGE `nameEn` `name_en` varchar(100) NULL');
      }
      if (await columnExists(conn, 'room_types', 'descriptionEn') && !(await columnExists(conn, 'room_types', 'description_en'))) {
        await conn.execute('ALTER TABLE `room_types` CHANGE `descriptionEn` `description_en` text NULL');
      }
      if (await columnExists(conn, 'room_types', 'weekendPrice') && !(await columnExists(conn, 'room_types', 'weekend_price'))) {
        await conn.execute('ALTER TABLE `room_types` CHANGE `weekendPrice` `weekend_price` decimal(10,2) NULL');
      }
      if (await columnExists(conn, 'room_types', 'maxSalesQuantity') && !(await columnExists(conn, 'room_types', 'max_sales_quantity'))) {
        await conn.execute('ALTER TABLE `room_types` CHANGE `maxSalesQuantity` `max_sales_quantity` int NOT NULL DEFAULT 10');
      }
      await addColumnIfMissing(conn, 'room_types', 'isActive', '`isActive` boolean NOT NULL DEFAULT true');
      await conn.execute('UPDATE room_types SET isActive = 0 WHERE id IN (34, 35)');
    }

    if (await tableExists(conn, 'home_config')) {
      await addColumnIfMissing(conn, 'home_config', 'heroTitle', '`heroTitle` varchar(200) NULL');
      await addColumnIfMissing(conn, 'home_config', 'heroSubtitle', '`heroSubtitle` varchar(500) NULL');
      await addColumnIfMissing(conn, 'home_config', 'announcementBar', '`announcementBar` varchar(500) NULL');
      await addColumnIfMissing(conn, 'home_config', 'lineOfficialUrl', '`lineOfficialUrl` varchar(500) NULL');
    }

    if (await tableExists(conn, 'room_availability')) {
      await addColumnIfMissing(conn, 'room_availability', 'maxSalesQuantity', '`maxSalesQuantity` int NOT NULL DEFAULT 10');
      await addColumnIfMissing(conn, 'room_availability', 'bookedQuantity', '`bookedQuantity` int NOT NULL DEFAULT 0');
      await addColumnIfMissing(conn, 'room_availability', 'weekdayPrice', '`weekdayPrice` decimal(10,2) NULL');
      await addColumnIfMissing(conn, 'room_availability', 'weekendPrice', '`weekendPrice` decimal(10,2) NULL');
      await addColumnIfMissing(conn, 'room_availability', 'isHolidayOverride', '`isHolidayOverride` boolean NULL');
      await addColumnIfMissing(conn, 'room_availability', 'reason', '`reason` varchar(200) NULL');
      await addColumnIfMissing(conn, 'room_availability', 'updatedBy', '`updatedBy` varchar(64) NULL');

      await conn.execute(`
        DELETE ra FROM room_availability ra
        INNER JOIN room_availability rb
          ON ra.roomTypeId = rb.roomTypeId
         AND DATE(ra.date) = DATE(rb.date)
         AND ra.id < rb.id
      `);
      await conn.execute('UPDATE room_availability SET date = TIMESTAMP(DATE(date))');

      if (!(await indexExists(conn, 'room_availability', 'room_availability_room_date_uidx'))) {
        await conn.execute(
          'ALTER TABLE `room_availability` ADD UNIQUE INDEX `room_availability_room_date_uidx` (`roomTypeId`, `date`)',
        );
      }
    }

    if (await tableExists(conn, 'payment_details')) {
      await conn.execute(
        "ALTER TABLE `payment_details` MODIFY COLUMN `paymentMethod` enum('bank_transfer','credit_card','ecpay','cash_on_site','line_pay') NOT NULL DEFAULT 'bank_transfer'",
      );
      await addColumnIfMissing(conn, 'payment_details', 'providerTransactionId', '`providerTransactionId` varchar(64) NULL');
      await addColumnIfMissing(conn, 'payment_details', 'providerOrderId', '`providerOrderId` varchar(64) NULL');
      await addColumnIfMissing(conn, 'payment_details', 'rawCallbackJson', '`rawCallbackJson` text NULL');
    }

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS notification_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        eventType VARCHAR(64) NOT NULL,
        bookingId INT NULL,
        roomTypeId INT NULL,
        targetDate VARCHAR(16) NULL,
        payload TEXT NOT NULL,
        messageText TEXT NOT NULL,
        status ENUM('sent', 'simulated', 'failed', 'skipped_missing_env') NOT NULL,
        errorMessage TEXT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    if (await tableExists(conn, 'notification_logs')) {
      await conn.execute(
        "ALTER TABLE `notification_logs` MODIFY COLUMN `status` enum('sent','simulated','failed','skipped_missing_env') NOT NULL",
      );
    }

    await conn.execute(`
      CREATE TABLE IF NOT EXISTS login_attempts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        attemptKey VARCHAR(191) NOT NULL,
        failures INT NOT NULL DEFAULT 0,
        resetAt TIMESTAMP NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY login_attempts_key_uidx (attemptKey)
      )
    `);
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS booking_rate_limits (
        id INT AUTO_INCREMENT PRIMARY KEY,
        limitKey VARCHAR(191) NOT NULL,
        hits INT NOT NULL DEFAULT 0,
        resetAt TIMESTAMP NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY booking_rate_limits_key_uidx (limitKey)
      )
    `);

    console.log('[Schema] Phase 1 quota hub schema is ready');
  } finally {
    await conn.end();
  }
}

export async function ensureQuotaHubSchema(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = runEnsure().catch(error => {
      ensurePromise = null;
      console.error('[Schema] Ensure failed:', error instanceof Error ? error.message : 'unknown error');
      throw error;
    });
  }
  return ensurePromise;
}
