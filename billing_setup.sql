CREATE TABLE IF NOT EXISTS sellers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  shop_name VARCHAR(150) NOT NULL,
  phone VARCHAR(25) NOT NULL UNIQUE,
  email VARCHAR(150) NULL,
  password_hash VARCHAR(255) NOT NULL,
  plan_code VARCHAR(30) NOT NULL DEFAULT 'base_10k',
  subscription_status ENUM('pending_payment', 'active', 'expired') NOT NULL DEFAULT 'pending_payment',
  subscription_expires_at DATETIME NULL,
  sms_enabled TINYINT(1) NOT NULL DEFAULT 0,
  sms_expires_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS billing_orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(100) NOT NULL UNIQUE,
  shop_name VARCHAR(150) NOT NULL,
  phone VARCHAR(25) NOT NULL,
  email VARCHAR(150) NULL,
  password_hash VARCHAR(255) NOT NULL,
  plan_code ENUM('base_10k', 'sms_3k', 'combo_13k') NOT NULL,
  amount_tzs INT NOT NULL,
  status ENUM('pending', 'paid', 'failed') NOT NULL DEFAULT 'pending',
  seller_id INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  CONSTRAINT fk_billing_orders_seller
    FOREIGN KEY (seller_id) REFERENCES sellers(id)
    ON DELETE SET NULL
);