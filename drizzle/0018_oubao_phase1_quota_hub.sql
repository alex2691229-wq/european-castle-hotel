-- Phase 1: Oubao cloud quota hub. Additive and safe for existing TiDB data.
-- Prefer applying via the API startup schema-ensure, which checks information_schema
-- before adding columns/indexes. This file is the canonical migration record.

ALTER TABLE `bookings` MODIFY COLUMN `status` enum('pending','confirmed','pending_payment','paid','cash_on_site','completed','cancelled','refunded','expired') NOT NULL DEFAULT 'pending';
ALTER TABLE `bookings` ADD COLUMN `paymentStatus` enum('pending_payment','paid','cancelled','refunded','expired') DEFAULT 'pending_payment';
ALTER TABLE `bookings` ADD COLUMN `bookingMode` enum('overnight','rest') NOT NULL DEFAULT 'overnight';
ALTER TABLE `bookings` ADD COLUMN `restHours` int NULL;
ALTER TABLE `bookings` ADD COLUMN `source` enum('website','line','ota','manual') NOT NULL DEFAULT 'website';
ALTER TABLE `bookings` ADD COLUMN `arrivalTime` varchar(32) NULL;
ALTER TABLE `bookings` ADD COLUMN `quantity` int NOT NULL DEFAULT 1;
ALTER TABLE `bookings` ADD COLUMN `confirmationCode` varchar(32) NULL;
ALTER TABLE `bookings` ADD COLUMN `linePayTransactionId` varchar(64) NULL;
ALTER TABLE `bookings` ADD COLUMN `linePayOrderId` varchar(64) NULL;
ALTER TABLE `bookings` ADD COLUMN `expiresAt` timestamp NULL;

ALTER TABLE `room_availability` ADD COLUMN `updatedBy` varchar(64) NULL;

ALTER TABLE `payment_details` MODIFY COLUMN `paymentMethod` enum('bank_transfer','credit_card','ecpay','cash_on_site','line_pay') NOT NULL DEFAULT 'bank_transfer';
ALTER TABLE `payment_details` ADD COLUMN `providerTransactionId` varchar(64) NULL;
ALTER TABLE `payment_details` ADD COLUMN `providerOrderId` varchar(64) NULL;
ALTER TABLE `payment_details` ADD COLUMN `rawCallbackJson` text NULL;

CREATE TABLE IF NOT EXISTS `notification_logs` (
  `id` int AUTO_INCREMENT NOT NULL,
  `eventType` varchar(64) NOT NULL,
  `bookingId` int NULL,
  `roomTypeId` int NULL,
  `targetDate` varchar(16) NULL,
  `payload` text NOT NULL,
  `messageText` text NOT NULL,
  `status` enum('sent','simulated','failed') NOT NULL,
  `errorMessage` text NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `notification_logs_id` PRIMARY KEY(`id`)
);

-- Unique (roomTypeId, date) is created by schema-ensure after de-duplicating existing rows.
