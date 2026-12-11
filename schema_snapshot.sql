-- Database Schema Snapshot
-- Database: defaultdb
-- Exported At: 2026-12-11T08:35:11.341Z

-- Table: billing_orders
CREATE TABLE IF NOT EXISTS `billing_orders` (
  `id` int NOT NULL auto_increment,
  `reference` varchar(100) NOT NULL,
  `shop_name` varchar(150) NOT NULL,
  `phone` varchar(25) NOT NULL,
  `email` varchar(150) NULL,
  `password_hash` varchar(255) NOT NULL,
  `plan_code` enum('base_10k','sms_3k','combo_13k') NOT NULL,
  `amount_tzs` int NOT NULL,
  `status` enum('pending','paid','failed') NOT NULL DEFAULT 'pending',
  `seller_id` int NULL,
  `created_at` datetime NULL DEFAULT CURRENT_TIMESTAMP DEFAULT_GENERATED,
  `paid_at` datetime NULL,
  PRIMARY KEY (`id`)
);

-- Table: orders
CREATE TABLE IF NOT EXISTS `orders` (
  `id` int unsigned NOT NULL auto_increment,
  `orderId` int NOT NULL,
  `wingaId` int unsigned NOT NULL,
  `productName` varchar(255) NULL,
  `customerName` varchar(255) NULL DEFAULT 'Customer',
  `buyingPrice` decimal(10,2) NULL DEFAULT 0.00,
  `sellingPrice` decimal(10,2) NULL DEFAULT 0.00,
  `totalAmount` decimal(10,2) NULL DEFAULT 0.00,
  `customerPhone` varchar(50) NOT NULL,
  `location` varchar(255) NULL DEFAULT 'Haikutajwa',
  `items` text NULL,
  `status` varchar(50) NULL DEFAULT 'Pending',
  `senderJid` varchar(255) NULL,
  `date` varchar(255) NULL,
  `productId` int unsigned NULL,
  PRIMARY KEY (`id`)
);

-- Table: password_resets
CREATE TABLE IF NOT EXISTS `password_resets` (
  `id` int unsigned NOT NULL auto_increment,
  `phone` varchar(50) NOT NULL,
  `otp` varchar(6) NOT NULL,
  `expiresAt` timestamp NOT NULL,
  `createdAt` timestamp NULL DEFAULT CURRENT_TIMESTAMP DEFAULT_GENERATED,
  PRIMARY KEY (`id`)
);

-- Table: products
CREATE TABLE IF NOT EXISTS `products` (
  `id` int unsigned NOT NULL auto_increment,
  `wingaId` int unsigned NOT NULL,
  `name` varchar(255) NOT NULL,
  `buyingPrice` decimal(10,2) NULL DEFAULT 0.00,
  `sellingPrice` decimal(10,2) NULL DEFAULT 0.00,
  `price` decimal(10,2) NULL DEFAULT 0.00,
  `category` varchar(100) NULL DEFAULT 'General',
  `size` varchar(50) NULL DEFAULT 'Standard',
  `description` text NULL,
  `stock` int NULL DEFAULT 10,
  `imageUrl` text NULL,
  `imageLocalPath` text NULL,
  `images` json NULL,
  `imageLocalPaths` json NULL,
  `dateAdded` timestamp NULL DEFAULT CURRENT_TIMESTAMP DEFAULT_GENERATED,
  `colors` varchar(255) NULL DEFAULT 'Kama pichani',
  PRIMARY KEY (`id`)
);

-- Table: reviews
CREATE TABLE IF NOT EXISTS `reviews` (
  `id` int unsigned NOT NULL auto_increment,
  `orderId` int NOT NULL,
  `rating` int NOT NULL,
  `comment` text NULL,
  `date` timestamp NULL DEFAULT CURRENT_TIMESTAMP DEFAULT_GENERATED,
  PRIMARY KEY (`id`)
);

-- Table: sellers
CREATE TABLE IF NOT EXISTS `sellers` (
  `id` int NOT NULL auto_increment,
  `shop_name` varchar(150) NOT NULL,
  `phone` varchar(25) NOT NULL,
  `email` varchar(150) NULL,
  `password_hash` varchar(255) NOT NULL,
  `plan_code` varchar(30) NOT NULL DEFAULT 'base_10k',
  `subscription_status` enum('pending_payment','active','expired') NOT NULL DEFAULT 'pending_payment',
  `subscription_expires_at` datetime NULL,
  `sms_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `sms_expires_at` datetime NULL,
  `created_at` datetime NULL DEFAULT CURRENT_TIMESTAMP DEFAULT_GENERATED,
  `updated_at` datetime NULL DEFAULT CURRENT_TIMESTAMP DEFAULT_GENERATED on update CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
);

-- Table: stats
CREATE TABLE IF NOT EXISTS `stats` (
  `key` varchar(50) NOT NULL,
  `value` int NULL DEFAULT 0,
  PRIMARY KEY (`key`)
);

-- Table: wingas
CREATE TABLE IF NOT EXISTS `wingas` (
  `id` int unsigned NOT NULL auto_increment,
  `name` varchar(255) NOT NULL,
  `phone` varchar(50) NOT NULL,
  `password` varchar(255) NOT NULL,
  `status` varchar(50) NULL DEFAULT 'active',
  `expiryDate` varchar(255) NULL,
  `dateAdded` timestamp NULL DEFAULT CURRENT_TIMESTAMP DEFAULT_GENERATED,
  `sms_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `location` varchar(255) NULL DEFAULT 'Tanzania',
  PRIMARY KEY (`id`)
);
